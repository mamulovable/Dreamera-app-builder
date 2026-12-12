import { NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { ensureProjectSchema } from "@/lib/db-schema"
import { PowerProviderError } from "@/lib/powers/errors"
import {
  deleteSupabaseSecret,
  ensureDreameraExternalFunction,
  listSupabaseSecretNames,
  upsertSupabaseSecret,
} from "@/lib/powers/supabase/management"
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
  try {
    const secrets = await listSupabaseSecretNames(project.id)
    return NextResponse.json({ secrets })
  } catch (cause) {
    if (cause instanceof PowerProviderError) return error(cause.message, cause.status)
    console.error("Listing Supabase secrets failed", cause)
    return error("Couldn't list Supabase secrets.", 500)
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { failure, project } = await ownedProject((await params).projectId)
  if (failure) return failure

  const body = (await request.json().catch(() => null)) as {
    name?: unknown
    value?: unknown
    ensureProxy?: unknown
  } | null

  try {
    if (body?.ensureProxy === true && body.name == null && body.value == null) {
      const deployed = await ensureDreameraExternalFunction(project.id)
      return NextResponse.json({ ok: true, function: deployed })
    }
    if (!body || typeof body.name !== "string" || typeof body.value !== "string") {
      return error("Send the secret name and value.", 400)
    }
    const secret = await upsertSupabaseSecret(project.id, { name: body.name, value: body.value })
    return NextResponse.json({ secret })
  } catch (cause) {
    if (cause instanceof PowerProviderError) return error(cause.message, cause.status)
    console.error("Saving a Supabase secret failed", cause)
    return error("Couldn't save that secret in Supabase.", 500)
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { failure, project } = await ownedProject((await params).projectId)
  if (failure) return failure

  const body = (await request.json().catch(() => null)) as { name?: unknown } | null
  if (!body || typeof body.name !== "string") return error("Send the secret name to remove.", 400)

  try {
    await deleteSupabaseSecret(project.id, body.name)
    return NextResponse.json({ ok: true })
  } catch (cause) {
    if (cause instanceof PowerProviderError) return error(cause.message, cause.status)
    console.error("Deleting a Supabase secret failed", cause)
    return error("Couldn't remove that secret.", 500)
  }
}
