import { and, asc, eq, inArray, sql } from "drizzle-orm"

import { db, messages, projects, screens, type Project, type Screen } from "@/db"
import { toProjectScreen, vitePagePath, type AgentEvent, type AppPlan } from "@/lib/agent-protocol"
import { mergePlan } from "@/lib/agent/changes"
import { settleBuildCredits } from "@/lib/billing/credits"
import { fillGeneratedImages, hasGeneratedImages, ImageApprovalNeeded } from "@/lib/imagekit"
import { materializeViteSite, sitePagesModule } from "@/lib/agent/vite-starter"
import { generateVitePage, vitePageProblems } from "@/lib/agent/vite-site"

export type ViteBuildLog = {
  buildId: string
  signal: AbortSignal
  emit: (event: AgentEvent) => void
  flush: () => Promise<void>
}

function listNames(rows: Screen[]) {
  return rows.map((row) => row.name).join(", ")
}

/**
 * Website v3 build: materialize the Vite starter once, then generate each page
 * component into screens.code while keeping the route registry in plan.site.files.
 */
export async function runViteBuildStep(log: ViteBuildLog, project: Project): Promise<boolean> {
  const plan = project.plan
  if (!plan) throw new Error(`Project ${project.id} has no plan to build.`)

  const streamWork = (delta: string) => log.emit({ type: "work-delta", delta })

  if (!plan.site?.files || plan.site.kind !== "vite") {
    log.emit({ type: "status", label: "Starting from the Vite + React + Tailwind template…" })
    const files = materializeViteSite(plan)
    await log.flush()
    const next = await mergePlan(project.id, { site: { kind: "vite", files } })
    log.emit({ type: "plan", plan: next })
    return true
  }

  const rows = await db.select().from(screens).where(eq(screens.projectId, project.id)).orderBy(asc(screens.position))
  const waiting = (row: Screen) => row.status === "pending" || row.status === "generating"
  const row = rows.find(waiting)
  if (row) {
    await writePage(log, project, plan, rows, row, streamWork)
    if (rows.some(waiting)) return true
  }

  const built = rows.filter((entry) => entry.status === "done")
  const failed = rows.filter((entry) => entry.status !== "done")

  // Keep the route registry aligned with finished pages only (so the zip stays runnable).
  const registry = sitePagesModule(
    plan.screens,
    built.map((row) => row.slug)
  )
  if (plan.site.files["src/site-pages.tsx"] !== registry) {
    await mergePlan(project.id, {
      site: { ...plan.site, files: { ...plan.site.files, "src/site-pages.tsx": registry } },
    })
  }
  const status = failed.length === 0 ? "ready" : "failed"
  const changes = plan.pendingChanges
  await db.update(projects).set({ status }).where(eq(projects.id, project.id))
  if (changes && status === "ready") await mergePlan(project.id, { pendingChanges: null, approved: true })
  log.emit({ type: "status", label: null })
  log.emit({ type: "project-status", status })

  const settled = await settleBuildCredits(log.buildId)
  const creditNote =
    settled.used > 0
      ? ` Used ${settled.used} credit${settled.used === 1 ? "" : "s"}${settled.refunded > 0 ? ` (returned ${settled.refunded} unused)` : ""}.`
      : settled.refunded > 0
        ? ` I returned the ${settled.refunded} credits for what didn't finish.`
        : ""
  log.emit({ type: "credits", used: settled.used, reserved: settled.reserved, refunded: settled.refunded })
  const content =
    failed.length === 0
      ? changes
        ? `${plan.appName} is updated.${creditNote} Click through the site in the preview, and tell me if you'd like anything else changed.`
        : `${plan.appName} is ready. I started from the Vite starter and built ${built.length} ${built.length === 1 ? "page" : "pages"}: ${listNames(built)}.${creditNote}\n\nClick through the site in the preview. Tell me what you'd like changed.`
      : built.length === 0
        ? `I couldn't build the pages this time.${creditNote} Use Retry on a page in the canvas and I'll try that one again.`
        : `I built ${built.length} of ${rows.length} pages. ${listNames(failed)} didn't come out right.${creditNote} Use Retry on a failed page and I'll rebuild it, keeping the finished pages.`

  const saved = await db.transaction(async (tx) => {
    if (failed.length === 0) await tx.update(messages).set({ handled: true }).where(eq(messages.projectId, project.id))
    const [message] = await tx
      .insert(messages)
      .values({ projectId: project.id, role: "assistant", content })
      .returning({ id: messages.id, role: messages.role, content: messages.content, plan: messages.plan })
    return message
  })
  log.emit({ type: "message", message: saved })
  return false
}

async function writePage(
  log: ViteBuildLog,
  project: Project,
  plan: AppPlan,
  rows: Screen[],
  row: Screen,
  streamWork: (delta: string) => void
) {
  const screen = plan.screens[row.position]
  const request = plan.pendingChanges?.edits[row.slug]
  const edit = row.code && request ? { code: row.code, request } : null
  const label = `${screen.name} (${row.position + 1} of ${rows.length})`
  const filePath = vitePagePath(screen.id, row.position)
  const [generating] = await db
    .update(screens)
    .set({ status: "generating", ...(edit ? {} : { code: null }) })
    .where(eq(screens.id, row.id))
    .returning()
  Object.assign(row, generating)
  log.emit({ type: "screen", screen: toProjectScreen({ ...row, code: null }) })
  log.emit({ type: "status", label: `Designing ${label}…` })

  try {
    let wrote = false
    let code = await generateVitePage(plan, screen, row.position, edit, log.signal, (delta) => {
      if (!wrote) {
        wrote = true
        log.emit({ type: "status", label: `Writing ${label}…` })
      }
      log.emit({ type: "code-delta", screenId: row.id, delta })
      streamWork(delta)
    })
    const problems = vitePageProblems(code, plan, screen, row.position)
    if (problems.length > 0) throw new Error(problems[0])
    if (hasGeneratedImages(code)) log.emit({ type: "status", label: `Generating images for ${screen.name}…` })
    code = await fillGeneratedImages(project.id, code)
    await log.flush()

    const files = { ...(plan.site?.files ?? {}) }
    files[filePath] = code
    const doneSlugs = new Set(
      rows.filter((entry) => entry.status === "done" || entry.id === row.id).map((entry) => entry.slug)
    )
    doneSlugs.add(screen.id)
    files["src/site-pages.tsx"] = sitePagesModule(plan.screens, doneSlugs)

    const done = await db.transaction(async (tx) => {
      if (request) {
        await tx
          .update(projects)
          .set({ plan: sql`${projects.plan} #- ${`{pendingChanges,edits,${row.slug}}`}::text[]` })
          .where(eq(projects.id, project.id))
      }
      await tx
        .update(projects)
        .set({ plan: sql`${projects.plan} || ${JSON.stringify({ site: { kind: "vite", files } })}::jsonb` })
        .where(eq(projects.id, project.id))
      const [saved] = await tx
        .update(screens)
        .set({ status: "done", code, filePath })
        .where(eq(screens.id, row.id))
        .returning()
      return saved
    })
    Object.assign(row, done)
    log.emit({ type: "plan", plan: { ...plan, site: { kind: "vite", files } } })
  } catch (error) {
    if (log.signal.aborted || error instanceof ImageApprovalNeeded || (error instanceof Error && error.message === "Another execution took over this build.")) throw error
    console.error(`Generating Vite page "${screen.name}" failed`, error)
    const [failed] = await db.update(screens).set({ status: "failed" }).where(eq(screens.id, row.id)).returning()
    Object.assign(row, failed)
  }
  log.emit({ type: "screen", screen: toProjectScreen(row) })
}

/** Marks unfinished Vite pages pending again. */
export async function queueVitePages(projectId: string, plan: AppPlan, onlySlugs?: string[]) {
  const existing = await db.select().from(screens).where(eq(screens.projectId, projectId)).orderBy(asc(screens.position))
  const matches =
    existing.length === plan.screens.length &&
    existing.every(
      (row, index) =>
        row.slug === plan.screens[index].id &&
        row.name === plan.screens[index].name &&
        row.filePath === vitePagePath(plan.screens[index].id, index)
    )
  const rows = matches
    ? existing
    : await db.transaction(async (tx) => {
        await tx.delete(screens).where(eq(screens.projectId, projectId))
        return tx
          .insert(screens)
          .values(
            plan.screens.map((screen, position) => ({
              projectId,
              slug: screen.id,
              name: screen.name,
              position,
              layout: screen.layout,
              filePath: vitePagePath(screen.id, position),
            }))
          )
          .returning()
      })
  const queued = (row: Screen) => row.status !== "done" && (!onlySlugs || onlySlugs.includes(row.slug))
  const ids = rows.filter(queued).map((row) => row.id)
  if (ids.length > 0) {
    await db.update(screens).set({ status: "pending" }).where(and(eq(screens.projectId, projectId), inArray(screens.id, ids)))
  }
  return rows.map((row) => (queued(row) ? { ...row, status: "pending" as const } : row))
}
