import { and, count, desc, eq, inArray } from "drizzle-orm"

import { appPushCampaigns, appPushTokens, db } from "@/db"
import { createInboxMessage } from "@/lib/ops/inbox"

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
const PREVIEW_TOKEN = "preview-token"
const MAX_BATCH = 100

export class PushOpsError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = "PushOpsError"
    this.status = status
  }
}

function isExpoPushToken(token: string) {
  return (
    /^ExponentPushToken\[.+\]$/.test(token) ||
    /^ExpoPushToken\[.+\]$/.test(token)
  )
}

export async function registerPushToken(
  projectId: string,
  input: {
    token: string
    appUserId?: string | null
    email?: string | null
    platform?: string | null
  }
) {
  const token = input.token.trim()
  if (!token || token === PREVIEW_TOKEN) {
    throw new PushOpsError("That device isn't ready for push yet. Use a native install (APK/IPA), not the web preview.")
  }
  if (!isExpoPushToken(token)) {
    throw new PushOpsError("That doesn't look like an Expo push token.")
  }

  const appUserId = input.appUserId?.trim() || null
  const email = input.email?.trim().toLowerCase() || null
  const platform = input.platform?.trim().slice(0, 40) || null

  const [row] = await db
    .insert(appPushTokens)
    .values({
      projectId,
      token,
      appUserId,
      email,
      platform,
      lastSeenAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [appPushTokens.projectId, appPushTokens.token],
      set: {
        ...(appUserId ? { appUserId } : {}),
        ...(email ? { email } : {}),
        ...(platform ? { platform } : {}),
        lastSeenAt: new Date(),
      },
    })
    .returning({ id: appPushTokens.id })

  return { ok: true as const, id: row.id }
}

export async function countPushDevices(projectId: string) {
  const [row] = await db
    .select({ value: count() })
    .from(appPushTokens)
    .where(eq(appPushTokens.projectId, projectId))
  return Number(row?.value ?? 0)
}

export async function listRecentPushCampaigns(projectId: string, limit = 5) {
  return db
    .select({
      id: appPushCampaigns.id,
      title: appPushCampaigns.title,
      body: appPushCampaigns.body,
      total: appPushCampaigns.total,
      accepted: appPushCampaigns.accepted,
      failed: appPushCampaigns.failed,
      createdAt: appPushCampaigns.createdAt,
    })
    .from(appPushCampaigns)
    .where(eq(appPushCampaigns.projectId, projectId))
    .orderBy(desc(appPushCampaigns.createdAt))
    .limit(limit)
}

type ExpoTicket = {
  status?: string
  id?: string
  message?: string
  details?: { error?: string }
}

/** Send a push to every registered device for the project. Tracks the campaign in Dreamera. */
export async function broadcastPush(
  projectId: string,
  input: { title: string; body: string }
) {
  const title = input.title.trim()
  const body = input.body.trim()
  if (!title) throw new PushOpsError("Add a title.")
  if (!body) throw new PushOpsError("Add a message.")
  if (title.length > 120) throw new PushOpsError("Title is too long.")
  if (body.length > 2000) throw new PushOpsError("Message is too long.")

  const devices = await db
    .select({ id: appPushTokens.id, token: appPushTokens.token })
    .from(appPushTokens)
    .where(eq(appPushTokens.projectId, projectId))

  if (devices.length === 0) {
    throw new PushOpsError(
      "No devices yet. Customers need a native install, to allow notifications, and to open the app once.",
      400
    )
  }
  if (devices.length > 500) {
    throw new PushOpsError("Push is limited to 500 devices per send for now.")
  }

  let accepted = 0
  let failed = 0
  const deadTokenIds: string[] = []

  for (let i = 0; i < devices.length; i += MAX_BATCH) {
    const batch = devices.slice(i, i + MAX_BATCH)
    const response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        accept: "application/json",
        "accept-encoding": "gzip, deflate",
        "content-type": "application/json",
      },
      body: JSON.stringify(
        batch.map((device) => ({
          to: device.token,
          title,
          body,
          sound: "default",
        }))
      ),
    })

    const payload = (await response.json().catch(() => null)) as
      | { data?: ExpoTicket[]; errors?: unknown }
      | null

    if (!response.ok) {
      failed += batch.length
      continue
    }

    const tickets = Array.isArray(payload?.data) ? payload.data : []
    for (let index = 0; index < batch.length; index += 1) {
      const ticket = tickets[index]
      if (ticket?.status === "ok") {
        accepted += 1
        continue
      }
      failed += 1
      const errorCode = ticket?.details?.error
      if (errorCode === "DeviceNotRegistered") {
        deadTokenIds.push(batch[index].id)
      }
    }
  }

  if (deadTokenIds.length > 0) {
    await db
      .delete(appPushTokens)
      .where(and(eq(appPushTokens.projectId, projectId), inArray(appPushTokens.id, deadTokenIds)))
  }

  const [campaign] = await db
    .insert(appPushCampaigns)
    .values({
      projectId,
      title,
      body,
      total: devices.length,
      accepted,
      failed,
    })
    .returning({
      id: appPushCampaigns.id,
      total: appPushCampaigns.total,
      accepted: appPushCampaigns.accepted,
      failed: appPushCampaigns.failed,
    })

  const inbox = await createInboxMessage(projectId, { title, body }).catch(() => null)

  return {
    campaignId: campaign.id,
    inboxId: inbox?.id ?? null,
    total: campaign.total,
    accepted: campaign.accepted,
    failed: campaign.failed,
    removedInvalid: deadTokenIds.length,
  }
}
