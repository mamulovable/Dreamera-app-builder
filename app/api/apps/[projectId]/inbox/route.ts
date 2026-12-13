import { NextResponse, type NextRequest } from "next/server"
import { eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { ensureProjectSchema } from "@/lib/db-schema"
import { InboxOpsError, listInboxForUser, markInboxRead } from "@/lib/ops/inbox"

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const rates = new Map<string, { count: number; resets: number }>()

function limited(projectId: string, address: string) {
  const now = Date.now()
  if (rates.size > 5_000) rates.clear()
  const key = `${projectId}:${address}`
  const rate = rates.get(key)
  if (!rate || rate.resets <= now) {
    rates.set(key, { count: 1, resets: now + 60_000 })
    return false
  }
  rate.count += 1
  return rate.count > 60
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS })
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}

async function existingProject(projectId: string) {
  if (!UUID_PATTERN.test(projectId)) return null
  await ensureProjectSchema()
  const [project] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1)
  return project ?? null
}

/** Generated apps list in-app notifications from Dreamera Ops. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (limited(projectId, address)) return json({ message: "Too many requests. Try again in a minute." }, 429)

  const project = await existingProject(projectId)
  if (!project) return json({ message: "This app isn't available." }, 404)

  const userId = request.nextUrl.searchParams.get("userId")?.trim() || null
  const messages = await listInboxForUser(projectId, userId)
  return json({
    messages: messages.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      read: row.read,
    })),
    unread: messages.filter((row) => !row.read).length,
  })
}

/** Mark one inbox message as read for a signed-in app user. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (limited(projectId, address)) return json({ message: "Too many requests. Try again in a minute." }, 429)

  const project = await existingProject(projectId)
  if (!project) return json({ message: "This app isn't available." }, 404)

  const body = (await request.json().catch(() => null)) as { messageId?: unknown; userId?: unknown } | null
  try {
    const result = await markInboxRead(
      projectId,
      typeof body?.messageId === "string" ? body.messageId : "",
      typeof body?.userId === "string" ? body.userId : ""
    )
    return json(result)
  } catch (error) {
    if (error instanceof InboxOpsError) return json({ message: error.message }, error.status)
    console.error("Inbox mark-read failed", error)
    return json({ message: "Couldn't update that notification." }, 502)
  }
}
