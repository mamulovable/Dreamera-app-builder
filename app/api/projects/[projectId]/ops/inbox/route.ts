import { NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { ensureProjectSchema } from "@/lib/db-schema"
import { createInboxMessage, InboxOpsError, setProjectInboxEnabled } from "@/lib/ops/inbox"
import { isPaidPlan } from "@/lib/plans"
import { getCurrentUser } from "@/lib/session"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function error(message: string, status: number, code?: string) {
  return NextResponse.json({ error: message, code }, { status })
}

async function ownedProject(projectId: string) {
  const user = await getCurrentUser().catch(() => null)
  if (!user) return { failure: error("Please sign in to continue.", 401) }
  if (!UUID_PATTERN.test(projectId)) return { failure: error("Project not found.", 404) }
  await ensureProjectSchema()
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, user.id)))
  if (!project) return { failure: error("Project not found.", 404) }
  return { project, user }
}

/** In-app inbox broadcast. Works without push tokens — customers see it when they open the app. */
export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { failure, project, user } = await ownedProject((await params).projectId)
  if (failure) return failure
  if (!isPaidPlan(user.plan)) {
    return error("In-app notifications are part of Starter and higher plans.", 403, "credits")
  }

  const body = (await request.json().catch(() => null)) as {
    action?: unknown
    title?: unknown
    body?: unknown
    confirm?: unknown
  } | null

  if (body?.action === "enable") {
    try {
      const plan = await setProjectInboxEnabled(project, true)
      return NextResponse.json({ inboxEnabled: Boolean(plan.inboxEnabled) })
    } catch (cause) {
      if (cause instanceof InboxOpsError) return error(cause.message, cause.status)
      console.error("Enable inbox failed", cause)
      return error("We couldn't enable the in-app inbox. Please try again.", 500)
    }
  }

  if (!project.plan?.inboxEnabled) {
    return error("Enable the in-app inbox first so the app has a bell. Ask the agent, or use Enable in App Ops.", 400)
  }

  if (body?.confirm !== true) {
    return error("Confirm the notification before sending.", 400)
  }

  try {
    const row = await createInboxMessage(project.id, {
      title: typeof body?.title === "string" ? body.title : "",
      body: typeof body?.body === "string" ? body.body : "",
    })
    return NextResponse.json({
      id: row.id,
      title: row.title,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
    })
  } catch (cause) {
    if (cause instanceof InboxOpsError) return error(cause.message, cause.status)
    console.error("Ops inbox failed", cause)
    return error("We couldn't post that in-app notification. Please try again.", 500)
  }
}
