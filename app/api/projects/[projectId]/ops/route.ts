import { NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { ensureProjectSchema } from "@/lib/db-schema"
import { getOpsSummary } from "@/lib/ops/summary"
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

/** Paid owners: live site + customer signups (Supabase Auth when connected). */
export async function GET(_request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { failure, project, user } = await ownedProject((await params).projectId)
  if (failure) return failure
  try {
    const ops = await getOpsSummary(project.id, user.id, user.plan)
    return NextResponse.json(ops)
  } catch (cause) {
    console.error("Loading App Ops failed", cause)
    return error("We couldn't load App Ops. Please try again.", 500)
  }
}
