import { NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { ensureProjectSchema } from "@/lib/db-schema"
import { isPaidPlan } from "@/lib/plans"
import { broadcastPush, PushOpsError } from "@/lib/ops/push"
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
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, user.id)))
  if (!project) return { failure: error("Project not found.", 404) }
  return { project, user }
}

/**
 * Push broadcast to registered Expo devices.
 * Available on Starter and above.
 */
export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { failure, project, user } = await ownedProject((await params).projectId)
  if (failure) return failure
  if (!isPaidPlan(user.plan)) {
    return error("Push notifications are part of Starter and higher plans.", 403, "credits")
  }

  const body = (await request.json().catch(() => null)) as {
    title?: unknown
    body?: unknown
    confirm?: unknown
  } | null
  if (body?.confirm !== true) {
    return error("Confirm the push before sending.", 400)
  }

  try {
    const result = await broadcastPush(project.id, {
      title: typeof body?.title === "string" ? body.title : "",
      body: typeof body?.body === "string" ? body.body : "",
    })
    return NextResponse.json(result)
  } catch (cause) {
    if (cause instanceof PushOpsError) return error(cause.message, cause.status)
    console.error("Ops push failed", cause)
    return error("We couldn't send that push. Please try again.", 500)
  }
}
