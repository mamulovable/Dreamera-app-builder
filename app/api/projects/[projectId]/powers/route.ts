import { NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { ensureProjectSchema } from "@/lib/db-schema"
import { deletePower, listPowerStatuses } from "@/lib/powers/store"
import { isPowerId } from "@/lib/powers/protocol"
import { getCurrentUser } from "@/lib/session"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status })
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

export async function GET(_request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { failure, project } = await ownedProject((await params).projectId)
  if (failure) return failure
  const powers = await listPowerStatuses(project.id)
  return NextResponse.json({ powers })
}

export async function DELETE(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { failure, project } = await ownedProject((await params).projectId)
  if (failure) return failure

  const body = (await request.json().catch(() => null)) as { powerId?: unknown } | null
  if (!isPowerId(body?.powerId)) return error("Send a Power id: supabase, resend, brevo, or paystack.", 400)

  await deletePower(project.id, body.powerId)
  const powers = await listPowerStatuses(project.id)
  return NextResponse.json({ powers })
}
