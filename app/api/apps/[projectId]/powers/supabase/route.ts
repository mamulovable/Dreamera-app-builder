import { NextResponse, type NextRequest } from "next/server"
import { eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { ensureProjectSchema } from "@/lib/db-schema"
import { getPowerRow, toPowerStatus } from "@/lib/powers/store"

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS })
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}

/** Public Supabase client config for a connected Power (URL + anon key only). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  if (!UUID_PATTERN.test(projectId)) return json({ message: "This app isn't available." }, 404)

  await ensureProjectSchema()
  const [project] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1)
  if (!project) return json({ message: "This app isn't available." }, 404)

  const row = await getPowerRow(projectId, "supabase")
  const status = toPowerStatus("supabase", row)
  if (status.state !== "connected" || !status.publicConfig?.projectUrl || !status.publicConfig?.anonKey) {
    return json({ message: "Supabase Power isn't connected for this app." }, 404)
  }

  return json({
    ok: true,
    projectUrl: status.publicConfig.projectUrl,
    anonKey: status.publicConfig.anonKey,
    projectRef: status.publicConfig.projectRef ?? null,
  })
}
