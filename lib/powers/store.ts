// Server-only persistence for installed Powers. Credentials are sealed at rest.

import { and, eq } from "drizzle-orm"

import { db, projectPowers } from "@/db"
import { seal, unseal } from "@/lib/cloudhike/crypto"
import { POWER_CATALOG } from "@/lib/powers/catalog"
import type { PowerId, PowerState, PowerStatus } from "@/lib/powers/protocol"

export type PowerRow = typeof projectPowers.$inferSelect

export type SupabaseGrant = {
  accessToken: string
  refreshToken: string | null
  expiresAt: number | null
  clientId: string
  clientSecret: string
  mcpUrl: string
}

export type ResendCredentials = { apiKey: string; fromEmail: string }
export type BrevoCredentials = { apiKey: string; fromEmail: string; fromName?: string }
export type PaystackCredentials = { secretKey: string; publicKey: string }

export type PowerCredentials = ResendCredentials | BrevoCredentials | PaystackCredentials | Record<string, string>

function sealJson(value: unknown) {
  return seal(JSON.stringify(value))
}

function unsealJson<T>(sealed: string | null): T | null {
  if (!sealed) return null
  try {
    return JSON.parse(unseal(sealed)) as T
  } catch (error) {
    console.error("Reading sealed Power credentials failed", error)
    return null
  }
}

export async function listPowerRows(projectId: string) {
  return db.select().from(projectPowers).where(eq(projectPowers.projectId, projectId))
}

export async function getPowerRow(projectId: string, powerId: PowerId) {
  const [row] = await db
    .select()
    .from(projectPowers)
    .where(and(eq(projectPowers.projectId, projectId), eq(projectPowers.powerId, powerId)))
    .limit(1)
  return row ?? null
}

export function toPowerStatus(powerId: PowerId, row: PowerRow | null): PowerStatus {
  const def = POWER_CATALOG[powerId]
  const config = (row?.config ?? null) as Record<string, string> | null
  const summary =
    powerId === "supabase"
      ? config?.projectName || config?.projectRef || null
      : powerId === "resend" || powerId === "brevo"
        ? config?.fromEmail || null
        : powerId === "paystack"
          ? config?.publicKey
            ? `Public key ${config.publicKey.slice(0, 10)}…`
            : null
          : null

  return {
    id: powerId,
    name: def.name,
    shortName: def.shortName,
    description: def.description,
    category: def.category,
    connectKind: def.connectKind,
    state: (row?.state as PowerState | undefined) ?? "disconnected",
    summary,
    dashboardUrl:
      powerId === "supabase" && config?.projectRef
        ? `https://supabase.com/dashboard/project/${encodeURIComponent(config.projectRef)}`
        : def.dashboardUrl ?? null,
    error: row?.error ?? null,
    publicConfig: publicConfigFor(powerId, config),
  }
}

function publicConfigFor(powerId: PowerId, config: Record<string, string> | null) {
  if (!config) return null
  if (powerId === "supabase") {
    const out: Record<string, string> = {}
    if (config.projectUrl) out.projectUrl = config.projectUrl
    if (config.anonKey) out.anonKey = config.anonKey
    if (config.projectRef) out.projectRef = config.projectRef
    return Object.keys(out).length ? out : null
  }
  if (powerId === "resend") {
    return config.fromEmail ? { fromEmail: config.fromEmail } : null
  }
  if (powerId === "brevo") {
    const out: Record<string, string> = {}
    if (config.fromEmail) out.fromEmail = config.fromEmail
    if (config.fromName) out.fromName = config.fromName
    return Object.keys(out).length ? out : null
  }
  if (powerId === "paystack") {
    return config.publicKey ? { publicKey: config.publicKey } : null
  }
  return null
}

export async function listPowerStatuses(projectId: string): Promise<PowerStatus[]> {
  const rows = await listPowerRows(projectId)
  const byId = new Map(rows.map((row) => [row.powerId, row]))
  return (Object.keys(POWER_CATALOG) as PowerId[]).map((id) => toPowerStatus(id, byId.get(id) ?? null))
}

export async function upsertPower(
  projectId: string,
  powerId: PowerId,
  input: {
    state: PowerState
    credentials?: PowerCredentials | null
    grant?: SupabaseGrant | null
    config?: Record<string, string> | null
    error?: string | null
  }
) {
  const values = {
    projectId,
    powerId,
    state: input.state,
    credentials: input.credentials === undefined ? undefined : input.credentials ? sealJson(input.credentials) : null,
    accessToken: input.grant === undefined ? undefined : input.grant ? seal(input.grant.accessToken) : null,
    refreshToken:
      input.grant === undefined ? undefined : input.grant?.refreshToken ? seal(input.grant.refreshToken) : null,
    tokenExpiresAt: input.grant === undefined ? undefined : input.grant?.expiresAt ? new Date(input.grant.expiresAt) : null,
    oauthClientId: input.grant === undefined ? undefined : input.grant?.clientId ?? null,
    oauthClientSecret: input.grant === undefined ? undefined : input.grant ? seal(input.grant.clientSecret) : null,
    mcpUrl: input.grant === undefined ? undefined : input.grant?.mcpUrl ?? null,
    config: input.config === undefined ? undefined : input.config,
    error: input.error === undefined ? undefined : input.error,
    connectedAt: input.state === "connected" ? new Date() : undefined,
    updatedAt: new Date(),
  }

  const existing = await getPowerRow(projectId, powerId)
  if (existing) {
    const [row] = await db
      .update(projectPowers)
      .set({
        state: values.state,
        ...(values.credentials !== undefined ? { credentials: values.credentials } : {}),
        ...(values.accessToken !== undefined ? { accessToken: values.accessToken } : {}),
        ...(values.refreshToken !== undefined ? { refreshToken: values.refreshToken } : {}),
        ...(values.tokenExpiresAt !== undefined ? { tokenExpiresAt: values.tokenExpiresAt } : {}),
        ...(values.oauthClientId !== undefined ? { oauthClientId: values.oauthClientId } : {}),
        ...(values.oauthClientSecret !== undefined ? { oauthClientSecret: values.oauthClientSecret } : {}),
        ...(values.mcpUrl !== undefined ? { mcpUrl: values.mcpUrl } : {}),
        ...(values.config !== undefined ? { config: values.config ?? {} } : {}),
        ...(values.error !== undefined ? { error: values.error } : {}),
        ...(values.connectedAt ? { connectedAt: values.connectedAt } : {}),
        updatedAt: values.updatedAt,
      })
      .where(and(eq(projectPowers.projectId, projectId), eq(projectPowers.powerId, powerId)))
      .returning()
    return row
  }

  const [row] = await db
    .insert(projectPowers)
    .values({
      projectId,
      powerId,
      state: values.state,
      credentials: values.credentials ?? null,
      accessToken: values.accessToken ?? null,
      refreshToken: values.refreshToken ?? null,
      tokenExpiresAt: values.tokenExpiresAt ?? null,
      oauthClientId: values.oauthClientId ?? null,
      oauthClientSecret: values.oauthClientSecret ?? null,
      mcpUrl: values.mcpUrl ?? null,
      config: values.config ?? {},
      error: values.error ?? null,
      connectedAt: values.connectedAt ?? null,
    })
    .returning()
  return row
}

export async function deletePower(projectId: string, powerId: PowerId) {
  const deleted = await db
    .delete(projectPowers)
    .where(and(eq(projectPowers.projectId, projectId), eq(projectPowers.powerId, powerId)))
    .returning({ powerId: projectPowers.powerId })
  return deleted.length > 0
}

export function readResendCredentials(row: PowerRow): ResendCredentials | null {
  return unsealJson<ResendCredentials>(row.credentials)
}

export function readBrevoCredentials(row: PowerRow): BrevoCredentials | null {
  return unsealJson<BrevoCredentials>(row.credentials)
}

export function readPaystackCredentials(row: PowerRow): PaystackCredentials | null {
  return unsealJson<PaystackCredentials>(row.credentials)
}

export function readSupabaseGrant(row: PowerRow): SupabaseGrant | null {
  if (!row.accessToken || !row.oauthClientId || !row.oauthClientSecret || !row.mcpUrl) return null
  try {
    return {
      accessToken: unseal(row.accessToken),
      refreshToken: row.refreshToken ? unseal(row.refreshToken) : null,
      expiresAt: row.tokenExpiresAt ? row.tokenExpiresAt.getTime() : null,
      clientId: row.oauthClientId,
      clientSecret: unseal(row.oauthClientSecret),
      mcpUrl: row.mcpUrl,
    }
  } catch (error) {
    console.error("Reading Supabase Power grant failed", error)
    return null
  }
}
