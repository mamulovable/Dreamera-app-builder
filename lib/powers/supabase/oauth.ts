// Supabase hosted MCP OAuth (dynamic client registration + PKCE).

import { createHash, randomBytes } from "node:crypto"

import { seal, unseal } from "@/lib/cloudhike/crypto"
import { appReturnOrigin } from "@/lib/cloudhike/client"

export const SUPABASE_MCP_URL = "https://mcp.supabase.com/mcp"
const RESOURCE_METADATA = "https://mcp.supabase.com/.well-known/oauth-protected-resource/mcp"
const AUTH_SERVER = "https://api.supabase.com"
const AUTHORIZE_URL = `${AUTH_SERVER}/v1/oauth/authorize`
const TOKEN_URL = `${AUTH_SERVER}/v1/oauth/token`
const REGISTER_URL = `${AUTH_SERVER}/platform/oauth/apps/register`

export const SUPABASE_POWER_STATE_COOKIE = "dreamera_supabase_power"
export const SUPABASE_POWER_STATE_MAX_AGE = 60 * 30

const SCOPES = [
  "organizations:read",
  "projects:read",
  "projects:write",
  "database:read",
  "database:write",
  "analytics:read",
  "secrets:read",
  "edge_functions:read",
  "edge_functions:write",
  "environment:read",
  "environment:write",
  "storage:read",
  "storage:write",
].join(" ")

export type SupabaseOAuthPending = {
  state: string
  projectId: string
  clientId: string
  clientSecret: string
  codeVerifier: string
}

export type SupabaseTokenResult = {
  accessToken: string
  refreshToken: string | null
  expiresAt: number | null
}

function base64Url(buffer: Buffer) {
  return buffer.toString("base64url")
}

export function createPkce() {
  const codeVerifier = base64Url(randomBytes(32))
  const codeChallenge = base64Url(createHash("sha256").update(codeVerifier).digest())
  return { codeVerifier, codeChallenge }
}

export function supabaseCallbackUrl(fallbackOrigin: string) {
  return new URL("/api/powers/supabase/callback", appReturnOrigin(fallbackOrigin)).toString()
}

export async function registerSupabaseOAuthClient(redirectUri: string) {
  const response = await fetch(REGISTER_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Dreamera Powers",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "client_secret_post",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
    cache: "no-store",
  })
  const data = (await response.json().catch(() => null)) as {
    client_id?: string
    client_secret?: string
    error?: string
  } | null
  if (!response.ok || !data?.client_id || !data?.client_secret) {
    throw new Error(data?.error || `Supabase OAuth registration failed (${response.status}).`)
  }
  return { clientId: data.client_id, clientSecret: data.client_secret }
}

/** Confirms the protected-resource metadata still points at api.supabase.com. */
export async function assertSupabaseMcpResource() {
  const response = await fetch(RESOURCE_METADATA, { cache: "no-store" })
  if (!response.ok) throw new Error("Couldn't reach Supabase MCP authorization metadata.")
  const data = (await response.json().catch(() => null)) as { authorization_servers?: string[] } | null
  const servers = data?.authorization_servers ?? []
  if (!servers.some((server) => server.replace(/\/$/, "") === AUTH_SERVER)) {
    throw new Error("Supabase MCP authorization server changed. Update Dreamera's OAuth client.")
  }
}

export function supabaseAuthorizeUrl(input: {
  clientId: string
  redirectUri: string
  state: string
  codeChallenge: string
}) {
  const url = new URL(AUTHORIZE_URL)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("client_id", input.clientId)
  url.searchParams.set("redirect_uri", input.redirectUri)
  url.searchParams.set("state", input.state)
  url.searchParams.set("code_challenge", input.codeChallenge)
  url.searchParams.set("code_challenge_method", "S256")
  url.searchParams.set("scope", SCOPES)
  return url
}

export function sealPendingOAuth(pending: SupabaseOAuthPending) {
  return seal(JSON.stringify(pending))
}

export function unsealPendingOAuth(value: string): SupabaseOAuthPending | null {
  try {
    const pending = JSON.parse(unseal(value)) as SupabaseOAuthPending
    if (!pending?.state || !pending.projectId || !pending.clientId || !pending.clientSecret || !pending.codeVerifier) {
      return null
    }
    return pending
  } catch {
    return null
  }
}

async function tokenRequest(body: Record<string, string>): Promise<SupabaseTokenResult> {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
    cache: "no-store",
  })
  const data = (await response.json().catch(() => null)) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    error?: string
    error_description?: string
  } | null
  if (!response.ok || !data?.access_token) {
    throw new Error(data?.error_description || data?.error || `Supabase token exchange failed (${response.status}).`)
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt: typeof data.expires_in === "number" ? Date.now() + data.expires_in * 1000 : null,
  }
}

export function exchangeSupabaseCode(input: {
  code: string
  redirectUri: string
  clientId: string
  clientSecret: string
  codeVerifier: string
}) {
  return tokenRequest({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    client_id: input.clientId,
    client_secret: input.clientSecret,
    code_verifier: input.codeVerifier,
  })
}

export function refreshSupabaseToken(input: {
  refreshToken: string
  clientId: string
  clientSecret: string
}) {
  return tokenRequest({
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    client_id: input.clientId,
    client_secret: input.clientSecret,
  })
}
