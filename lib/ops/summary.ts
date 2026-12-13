import { eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { getBackendStatus } from "@/lib/cloudhike/backend"
import { countInboxMessages, listRecentInboxMessages } from "@/lib/ops/inbox"
import { countPushDevices, listRecentPushCampaigns } from "@/lib/ops/push"
import { isPaidPlan, type PlanId } from "@/lib/plans"
import { getPowerRow } from "@/lib/powers/store"
import { listSupabaseAuthUsers, supabaseAuthUsersDashboardUrl } from "@/lib/powers/supabase/management"
import { getWebPublish } from "@/lib/publish/web"
import type { WebPublishSummary } from "@/lib/publish-protocol"

export type OpsUser = {
  id: string
  email: string | null
  createdAt: string | null
  lastSignInAt: string | null
}

export type OpsSummary = {
  paid: boolean
  plan: PlanId
  web: Pick<WebPublishSummary, "url" | "status" | "publishedAt" | "error"> | null
  backend: {
    state: string
    accountConnected: boolean
    hasAuth: boolean
    dashboardUrl: string | null
  }
  supabase: {
    connected: boolean
    projectRef: string | null
    dashboardUrl: string | null
    authUsersUrl: string | null
  }
  brevo: {
    connected: boolean
    fromEmail: string | null
  }
  users: OpsUser[] | null
  usersSource: "supabase" | null
  usersError: string | null
  /** Honest guidance when we can't list users in-product (default CloudHike auth path). */
  usersHint: string | null
  /** How many emails a Starter+ broadcast can target right now. */
  broadcastRecipients: number
  /** Devices that registered an Expo push token. */
  pushDevices: number
  /** Recent Ops push campaigns for tracking in Dreamera. */
  pushCampaigns: {
    id: string
    title: string
    body: string
    total: number
    accepted: number
    failed: number
    createdAt: string
  }[]
  /** Bell + /inbox are in the generated app. Off until they enable it. */
  inboxEnabled: boolean
  inboxCount: number
  inboxMessages: {
    id: string
    title: string
    body: string
    createdAt: string
  }[]
}

/** Owner-facing snapshot for the App Ops dialog. Never returns secrets. */
export async function getOpsSummary(projectId: string, userId: number, plan: PlanId): Promise<OpsSummary> {
  const paid = isPaidPlan(plan)
  const [backend, web, supabaseRow, brevoRow] = await Promise.all([
    getBackendStatus(projectId, userId),
    getWebPublish(projectId, userId).catch(() => null),
    getPowerRow(projectId, "supabase"),
    getPowerRow(projectId, "brevo"),
  ])

  const supabaseConfig = (supabaseRow?.config ?? {}) as Record<string, string>
  const projectRef = supabaseRow?.state === "connected" ? supabaseConfig.projectRef?.trim() || null : null
  const supabaseConnected = Boolean(projectRef)
  const brevoConfig = (brevoRow?.config ?? {}) as Record<string, string>
  const brevoConnected = brevoRow?.state === "connected"
  const hasAuth = backend.services.some((service) => service.type === "auth")

  let users: OpsUser[] | null = null
  let usersSource: "supabase" | null = null
  let usersError: string | null = null
  let usersHint: string | null = null

  if (!paid) {
    usersHint = "App Ops is on Starter and higher — manage customers, email, push, and in-app inbox after you ship."
  } else if (supabaseConnected && projectRef) {
    try {
      const listed = await listSupabaseAuthUsers(projectId, { page: 1, perPage: 50 })
      users = listed
      usersSource = "supabase"
      if (listed.length === 0) {
        usersHint = "No signups in Supabase Auth yet. When people create accounts in your app, they’ll show up here."
      }
    } catch (cause) {
      usersError = cause instanceof Error ? cause.message : "Couldn't load Supabase Auth users."
      usersHint = "Open the Supabase Auth dashboard to manage users, or reconnect Supabase Power and try again."
    }
  } else if (hasAuth && backend.dashboardUrl) {
    usersHint =
      "This app signs people in with CloudHike Auth. Open your CloudHike dashboard to see accounts. Connect Supabase Power to list Auth users and email them from Ops."
  } else if (backend.accountConnected || backend.state === "ready") {
    usersHint = "Connect Authentication on the backend (or Supabase Power) so your app can sign people up — then you’ll manage them here."
  } else {
    usersHint = "Connect a backend or Supabase Power first. App Ops shows your live site and customer signups once those are ready."
  }

  const broadcastRecipients = users?.filter((row) => row.email).length ?? 0

  const [pushDevices, pushCampaignRows, inboxCount, inboxRows, projectRow] = paid
    ? await Promise.all([
        countPushDevices(projectId),
        listRecentPushCampaigns(projectId, 5),
        countInboxMessages(projectId),
        listRecentInboxMessages(projectId, 5),
        db.select({ plan: projects.plan }).from(projects).where(eq(projects.id, projectId)).then((rows) => rows[0] ?? null),
      ])
    : [0, [], 0, [], null]

  return {
    paid,
    plan,
    web: web
      ? {
          url: web.url,
          status: web.status,
          publishedAt: web.publishedAt,
          error: web.error,
        }
      : null,
    backend: {
      state: backend.state,
      accountConnected: backend.accountConnected,
      hasAuth,
      dashboardUrl: backend.dashboardUrl,
    },
    supabase: {
      connected: supabaseConnected,
      projectRef,
      dashboardUrl: projectRef ? `https://supabase.com/dashboard/project/${encodeURIComponent(projectRef)}` : null,
      authUsersUrl: projectRef ? supabaseAuthUsersDashboardUrl(projectRef) : null,
    },
    brevo: {
      connected: brevoConnected,
      fromEmail: brevoConnected ? brevoConfig.fromEmail?.trim() || null : null,
    },
    users,
    usersSource,
    usersError,
    usersHint,
    broadcastRecipients,
    pushDevices,
    pushCampaigns: pushCampaignRows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      total: row.total,
      accepted: row.accepted,
      failed: row.failed,
      createdAt: row.createdAt.toISOString(),
    })),
    inboxEnabled: Boolean(projectRow?.plan?.inboxEnabled),
    inboxCount,
    inboxMessages: inboxRows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
    })),
  }
}
