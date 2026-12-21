import { NextResponse } from "next/server"
import { and, desc, eq } from "drizzle-orm"

import { db, messages, projectAssets, projects, screens, type Project } from "@/db"
import {
  messageWithAssetsAndElement,
  parseMessageContent,
  type AgentEvent,
  type AgentRequest,
  type ElementContext,
  type MessageAsset,
} from "@/lib/agent-protocol"
import { activeBuild, followBuild, startBuild } from "@/lib/agent/builds"
import { applyAppChanges } from "@/lib/agent/changes"
import { runPlannerTurn } from "@/lib/agent/planner"
import { getRun, startRun, type ProjectRun } from "@/lib/agent/runs"
import {
  assertCanUseAgent,
  chargeForBuild,
  chargeForPlanTurn,
  chargeForScreenRetry,
  ensureDailyCredits,
  PlanLimitError,
  planLimitResponse,
  refundCharge,
  type BuildCharge,
} from "@/lib/billing/credits"
import { isAgentMode, isHtmlWebsite, isStaticWebsite, isViteWebsite, MAX_PROMPT_LENGTH, type AgentMode } from "@/lib/projects"
import { originFromRequest } from "@/lib/jobs"
import { getCurrentUser, type SessionUser } from "@/lib/session"
import { getObjectUrl } from "@/lib/storage"

// Planning takes seconds. Following a build's stream can take a few minutes. Hobby caps this at 300 seconds.
export const maxDuration = 300

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status })
}

/**
 * Runs the AppForge agent for a project and streams its progress as
 * newline-delimited JSON `AgentEvent`s. If the agent is already working on the
 * project, `start` attaches to that run instead of starting another.
 */
export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const user = await getCurrentUser().catch(() => null)
  if (!user) return error("Please sign in to continue.", 401)
  if (!UUID_PATTERN.test(projectId)) return error("Project not found.", 404)

  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, user.id)))
  if (!project) return error("Project not found.", 404)

  const body = (await request.json().catch(() => null)) as AgentRequest | null
  if (!body || !["start", "message", "confirm", "retry", "approve-images", "decline-images"].includes(body.action)) {
    return error("Invalid request.", 400)
  }
  const origin = originFromRequest(request)

  const build = await activeBuild(project.id)
  if (build) {
    if (body.action !== "start") return error("The agent is still working. Wait for it to finish first.", 409)
    return streamBuild(build.id, request)
  }

  const active = getRun(project.id)
  if (active) {
    if (body.action !== "start") return error("The agent is still working. Wait for it to finish first.", 409)
    return streamRun(active, request)
  }

  if (project.plan?.imageApproval && body.action === "message") {
    return error("Choose whether to generate more images first.", 409)
  }

  if (body.action === "message") {
    const content = String(body.content ?? "").trim()
    if (!content) return error("Write a message first.", 400)
    if (content.length > MAX_PROMPT_LENGTH) return error(`Keep your message under ${MAX_PROMPT_LENGTH} characters.`, 400)
    const mode: AgentMode = isAgentMode(body.mode) ? body.mode : "build"
    const dailyGranted = await ensureDailyCredits(user.id, user.plan).catch(() => 0)
    const creditsLeft = user.credits + dailyGranted
    if (mode !== "chat") {
      try {
        assertCanUseAgent(creditsLeft)
      } catch (cause) {
        if (cause instanceof PlanLimitError) return planLimitResponse(cause)
        throw cause
      }
    }
    const element = readElementContext(body.element)
    const assets = readAssetsContext(body.assets)
    const formatted = messageWithAssetsAndElement(content, element, assets, mode)
    await db.insert(messages).values({ projectId: project.id, role: "user", content: formatted })
    return streamRun(
      startRun(project.id, (run) => respond(run, project, { ...user, credits: creditsLeft }, origin, mode)),
      request
    )
  }

  if (body.action === "approve-images" || body.action === "decline-images") {
    const plan = project.plan
    if (!plan?.imageApproval || project.status !== "planning") {
      return error("There's no image approval waiting.", 409)
    }
    const approve = body.action === "approve-images"
    await ensureDailyCredits(user.id, user.plan).catch(() => 0)
    let charge: BuildCharge
    try {
      charge = await chargeForBuild(project, plan, user.plan)
    } catch (cause) {
      if (cause instanceof PlanLimitError) return planLimitResponse(cause)
      throw cause
    }
    const [updated] = await db
      .update(projects)
      .set({
        plan: {
          ...plan,
          imageApproval: null,
          extraImagesApproved: approve,
          extraImagesDeclined: !approve,
        },
      })
      .where(eq(projects.id, project.id))
      .returning()
    const nextPlan = updated.plan
    if (!nextPlan) {
      await refundCharge(project, charge)
      return error("There's no image approval waiting.", 409)
    }
    await db.insert(messages).values({
      projectId: project.id,
      role: "user",
      content: approve ? "Yes, generate the extra images." : "Use placeholders for the extra images.",
    })
    const [reply] = await db
      .insert(messages)
      .values({
        projectId: project.id,
        role: "assistant",
        content: approve
          ? "I'll generate the extra images and keep building."
          : "I'll use placeholders for the extra images and keep building.",
      })
      .returning({ id: messages.id, role: messages.role, content: messages.content, plan: messages.plan })
    const started = await startBuild(updated, nextPlan, [{ type: "message", message: reply }], charge, origin)
    return streamBuild(started.id, request)
  }

  if (body.action === "confirm") {
    const plan = project.plan
    if (plan?.imageApproval) return error("Choose whether to generate more images first.", 409)
    if (!plan || (project.status !== "planning" && project.status !== "failed")) {
      return error("There's no plan waiting for confirmation.", 409)
    }
    await ensureDailyCredits(user.id, user.plan).catch(() => 0)
    let charge: BuildCharge
    try {
      charge = await chargeForBuild(project, plan, user.plan)
    } catch (cause) {
      if (cause instanceof PlanLimitError) return planLimitResponse(cause)
      throw cause
    }
    await db.insert(messages).values({ projectId: project.id, role: "user", content: "Looks good, build it!" })
    const [reply] = await db
      .insert(messages)
      .values({
        projectId: project.id,
        role: "assistant",
        content: `On it! I'll build the ${plan.screens.length} ${isStaticWebsite(project.platform) ? "pages" : "screens"} one at a time, starting with ${plan.screens[0].name}.`,
      })
      .returning({ id: messages.id, role: messages.role, content: messages.content, plan: messages.plan })
    const started = await startBuild(project, plan, [{ type: "message", message: reply }], charge, origin)
    return streamBuild(started.id, request)
  }

  if (body.action === "retry") {
    const screenId = body.screenId?.trim()
    if (!screenId || !project.plan) return error("That screen isn't waiting for a retry.", 409)
    const [row] = await db
      .select()
      .from(screens)
      .where(and(eq(screens.projectId, project.id), eq(screens.slug, screenId)))
    if (!row || row.status !== "failed") return error("That screen isn't waiting for a retry.", 409)
    let charge: BuildCharge
    try {
      charge = await chargeForScreenRetry(project, row)
    } catch (cause) {
      if (cause instanceof PlanLimitError) return planLimitResponse(cause)
      throw cause
    }
    const [reply] = await db
      .insert(messages)
      .values({
        projectId: project.id,
        role: "assistant",
        content: `Retrying ${row.name}. I'll keep the screens that already built.`,
      })
      .returning({ id: messages.id, role: messages.role, content: messages.content, plan: messages.plan })
    const started = await startBuild(project, project.plan, [{ type: "message", message: reply }], charge, origin, [screenId])
    return streamBuild(started.id, request)
  }

  // "start": pick up wherever the project is.
  if (project.status === "building" && project.plan) {
    const started = await startBuild(project, project.plan, [], undefined, origin)
    return streamBuild(started.id, request)
  }
  const [last] = await db
    .select({ role: messages.role, content: messages.content })
    .from(messages)
    .where(and(eq(messages.projectId, project.id), eq(messages.archived, false)))
    .orderBy(desc(messages.createdAt))
    .limit(1)
  if (last?.role === "user") {
    const mode = parseMessageContent(last.content).mode
    const dailyGranted = await ensureDailyCredits(user.id, user.plan).catch(() => 0)
    return streamRun(
      startRun(project.id, (run) => respond(run, project, { ...user, credits: user.credits + dailyGranted }, origin, mode)),
      request
    )
  }
  return streamEvents([{ type: "done" }])
}

function readElementContext(value: unknown): ElementContext | null {
  const element = value as Partial<ElementContext> | null | undefined
  if (!element || typeof element !== "object") return null
  const { file, line, label, screen, snippet } = element
  if (typeof file !== "string" || typeof label !== "string" || typeof screen !== "string" || typeof snippet !== "string") return null
  if (!Number.isInteger(line)) return null
  return { file: file.slice(0, 200), line: line!, label: label.slice(0, 60), screen: screen.slice(0, 120), snippet }
}

function readAssetsContext(value: unknown): MessageAsset[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((a): a is MessageAsset => Boolean(a && typeof a === "object" && typeof a.fileName === "string"))
    .map((a) => ({
      id: typeof a.id === "string" ? a.id : crypto.randomUUID(),
      fileName: String(a.fileName).slice(0, 100),
      contentType: typeof a.contentType === "string" ? a.contentType : "application/octet-stream",
      url: typeof a.url === "string" ? a.url : null,
      size: typeof a.size === "number" ? a.size : undefined,
    }))
}

/** One planner turn, then the build if the person confirmed the plan or asked to change the built app. */
async function respond(
  run: ProjectRun,
  project: Project,
  user: SessionUser,
  origin: string | null,
  mode: AgentMode = "build"
) {
  const assetRows = await db
    .select({ fileName: projectAssets.fileName, storageKey: projectAssets.storageKey })
    .from(projectAssets)
    .where(eq(projectAssets.projectId, project.id))
  const assets = await Promise.all(
    assetRows.map(async (asset) => ({
      fileName: asset.fileName,
      url: await getObjectUrl(asset.storageKey).catch(() => null),
    }))
  )

  let creditsLeft = user.credits
  if (mode !== "chat") {
    try {
      const planCharge = await chargeForPlanTurn(project)
      creditsLeft -= planCharge.credits
      run.emit({ type: "credits", used: planCharge.credits })
    } catch (cause) {
      if (!(cause instanceof PlanLimitError)) throw cause
      run.emit({ type: "upgrade", reason: cause.reason })
      run.emit({ type: "error", message: cause.message })
      return
    }
  }

  const { confirmed, plan, changes } = await runPlannerTurn(run, project, assets, {
    plan: user.plan,
    credits: creditsLeft,
  })
  if (!changes && (!confirmed || !plan)) return

  // Paid for before anything changes, so a request that can't be paid for leaves the app as it was.
  let charge: BuildCharge
  try {
    charge = await chargeForBuild(project, changes ? changes.plan : plan!, user.plan)
  } catch (cause) {
    if (!(cause instanceof PlanLimitError)) throw cause
    run.emit({ type: "upgrade", reason: cause.reason })
    run.emit({ type: "error", message: cause.message })
    return
  }
  const nextPlan = changes
    ? await applyAppChanges(
        project.id,
        changes,
        isHtmlWebsite(project.platform) ? "html" : isViteWebsite(project.platform) ? "vite" : "expo"
      ).catch(async (cause) => {
        await refundCharge(project, charge)
        throw cause
      })
    : plan!
  // Keeps this request's stream going through the build. `startRun` sends the final `done`.
  const build = await startBuild(project, nextPlan, changes ? [{ type: "plan", plan: nextPlan }] : [], charge, origin)
  for await (const event of followBuild(build.id)) {
    if (event.type !== "done") run.emit(event)
  }
}

const encoder = new TextEncoder()
const encode = (event: AgentEvent) => encoder.encode(`${JSON.stringify(event)}\n`)

const STREAM_HEADERS = {
  "Content-Type": "application/x-ndjson; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  "X-Accel-Buffering": "no",
}

/** Streams a run's events to this request. Disconnecting stops the stream, not the run. */
function streamRun(run: ProjectRun, request: Request) {
  let unsubscribe = () => {}
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const close = () => {
        unsubscribe()
        try {
          controller.close()
        } catch {}
      }
      unsubscribe = run.subscribe((event) => {
        try {
          controller.enqueue(encode(event))
        } catch {
          return unsubscribe()
        }
        if (event.type === "done") close()
      })
      request.signal.addEventListener("abort", close)
    },
    cancel() {
      unsubscribe()
    },
  })
  return new Response(stream, { headers: STREAM_HEADERS })
}

/** Streams a build's events to this request, from the beginning. Disconnecting doesn't affect the build. */
function streamBuild(buildId: string, request: Request) {
  const events = followBuild(buildId, request.signal)
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await events.next()
        if (done) return controller.close()
        controller.enqueue(encode(value))
      } catch (error) {
        console.error("Following the build failed", error)
        controller.error(error)
      }
    },
    async cancel() {
      await events.return(undefined)
    },
  })
  return new Response(stream, { headers: STREAM_HEADERS })
}

function streamEvents(events: AgentEvent[]) {
  return new Response(events.map((e) => JSON.stringify(e)).join("\n") + "\n", { headers: STREAM_HEADERS })
}
