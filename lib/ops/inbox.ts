import { and, count, desc, eq, inArray } from "drizzle-orm"

import { appInboxMessages, appInboxReads, db, projects, type Project } from "@/db"
import type { AppPlan } from "@/lib/agent-protocol"

export class InboxOpsError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = "InboxOpsError"
    this.status = status
  }
}

export type InboxMessageRow = {
  id: string
  title: string
  body: string
  createdAt: Date
  read: boolean
}

export async function createInboxMessage(projectId: string, input: { title: string; body: string }) {
  const title = input.title.trim()
  const body = input.body.trim()
  if (!title) throw new InboxOpsError("Add a title.")
  if (!body) throw new InboxOpsError("Add a message.")
  if (title.length > 120) throw new InboxOpsError("Title is too long.")
  if (body.length > 2000) throw new InboxOpsError("Message is too long.")

  const [row] = await db
    .insert(appInboxMessages)
    .values({ projectId, title, body })
    .returning({
      id: appInboxMessages.id,
      title: appInboxMessages.title,
      body: appInboxMessages.body,
      createdAt: appInboxMessages.createdAt,
    })
  return row
}

export async function countInboxMessages(projectId: string) {
  const [row] = await db
    .select({ value: count() })
    .from(appInboxMessages)
    .where(eq(appInboxMessages.projectId, projectId))
  return Number(row?.value ?? 0)
}

export async function listRecentInboxMessages(projectId: string, limit = 5) {
  return db
    .select({
      id: appInboxMessages.id,
      title: appInboxMessages.title,
      body: appInboxMessages.body,
      createdAt: appInboxMessages.createdAt,
    })
    .from(appInboxMessages)
    .where(eq(appInboxMessages.projectId, projectId))
    .orderBy(desc(appInboxMessages.createdAt))
    .limit(limit)
}

export async function listInboxForUser(projectId: string, appUserId: string | null, limit = 50): Promise<InboxMessageRow[]> {
  const messages = await db
    .select({
      id: appInboxMessages.id,
      title: appInboxMessages.title,
      body: appInboxMessages.body,
      createdAt: appInboxMessages.createdAt,
    })
    .from(appInboxMessages)
    .where(eq(appInboxMessages.projectId, projectId))
    .orderBy(desc(appInboxMessages.createdAt))
    .limit(limit)

  if (messages.length === 0) return []

  const readIds = new Set<string>()
  if (appUserId) {
    const reads = await db
      .select({ messageId: appInboxReads.messageId })
      .from(appInboxReads)
      .where(
        and(
          eq(appInboxReads.projectId, projectId),
          eq(appInboxReads.appUserId, appUserId),
          inArray(
            appInboxReads.messageId,
            messages.map((row) => row.id)
          )
        )
      )
    for (const row of reads) readIds.add(row.messageId)
  }

  return messages.map((row) => ({
    ...row,
    read: readIds.has(row.id),
  }))
}

export async function setProjectInboxEnabled(project: Project, enabled: boolean) {
  if (!project.plan) {
    throw new InboxOpsError("Build the app first, then enable the in-app inbox.")
  }
  if (project.plan.site?.css || project.plan.site?.kind === "vite" || project.plan.site?.files) {
    throw new InboxOpsError("In-app inbox is for Expo apps, not HTML sites.")
  }
  const plan: AppPlan = { ...project.plan, inboxEnabled: enabled }
  const [row] = await db
    .update(projects)
    .set({ plan, updatedAt: new Date() })
    .where(eq(projects.id, project.id))
    .returning({ plan: projects.plan })
  return row?.plan ?? plan
}

export async function markInboxRead(projectId: string, messageId: string, appUserId: string) {
  const userId = appUserId.trim()
  if (!userId) throw new InboxOpsError("Sign in to mark notifications as read.")
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId)) {
    throw new InboxOpsError("Notification not found.", 404)
  }

  const [message] = await db
    .select({ id: appInboxMessages.id })
    .from(appInboxMessages)
    .where(and(eq(appInboxMessages.id, messageId), eq(appInboxMessages.projectId, projectId)))
    .limit(1)
  if (!message) throw new InboxOpsError("Notification not found.", 404)

  await db
    .insert(appInboxReads)
    .values({ projectId, messageId, appUserId: userId })
    .onConflictDoNothing()

  return { ok: true as const }
}
