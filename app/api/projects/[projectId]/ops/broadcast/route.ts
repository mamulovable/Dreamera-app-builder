import { NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { ensureProjectSchema } from "@/lib/db-schema"
import { isPaidPlan } from "@/lib/plans"
import { broadcastBrevoEmail, PowerProviderError } from "@/lib/powers/brevo"
import { getPowerRow } from "@/lib/powers/store"
import { listSupabaseAuthUsers } from "@/lib/powers/supabase/management"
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
 * Email broadcast to Supabase Auth users via Brevo.
 * Available on Starter and above (grab more paid users).
 */
export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { failure, project, user } = await ownedProject((await params).projectId)
  if (failure) return failure
  if (!isPaidPlan(user.plan)) {
    return error("Email broadcasts are part of Starter and higher plans.", 403, "credits")
  }

  const brevo = await getPowerRow(project.id, "brevo")
  if (!brevo || brevo.state !== "connected") {
    return error("Connect Brevo Power first (Powers → Brevo).", 400)
  }

  const body = (await request.json().catch(() => null)) as {
    subject?: unknown
    text?: unknown
    html?: unknown
    confirm?: unknown
  } | null
  if (body?.confirm !== true) {
    return error("Confirm the broadcast before sending.", 400)
  }
  const subject = typeof body?.subject === "string" ? body.subject.trim() : ""
  const text = typeof body?.text === "string" ? body.text.trim() : ""
  const html = typeof body?.html === "string" ? body.html.trim() : ""
  if (!subject) return error("Add a subject.", 400)
  if (!text && !html) return error("Add a message body.", 400)
  if (subject.length > 200) return error("Subject is too long.", 400)
  if (text.length > 20_000 || html.length > 40_000) return error("Message is too long.", 400)

  try {
    const users = await listSupabaseAuthUsers(project.id, { page: 1, perPage: 100 })
    const emails = users.map((row) => row.email).filter((email): email is string => Boolean(email))
    if (emails.length === 0) {
      return error("No customer emails to send to yet. Signups with email show up after people use your app.", 400)
    }
    const result = await broadcastBrevoEmail(project.id, {
      to: emails,
      subject,
      ...(text ? { text } : {}),
      ...(html ? { html } : {}),
    })
    return NextResponse.json(result)
  } catch (cause) {
    if (cause instanceof PowerProviderError) return error(cause.message, cause.status)
    console.error("Ops broadcast failed", cause)
    return error("We couldn't send that broadcast. Please try again.", 500)
  }
}
