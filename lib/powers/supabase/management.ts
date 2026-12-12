// Supabase Management API helpers for secrets + Edge Function deploy (server-only).

import { PowerProviderError } from "@/lib/powers/errors"
import { getPowerRow, type SupabaseGrant } from "@/lib/powers/store"
import { ensureFreshSupabaseGrant } from "@/lib/powers/supabase/mcp"
import {
  DREAMERA_EXTERNAL_FUNCTION_SLUG,
  DREAMERA_EXTERNAL_FUNCTION_SOURCE,
} from "@/lib/powers/supabase/external-function"

const API = "https://api.supabase.com/v1"

export type SupabaseSecretName = { name: string; updatedAt?: string | null }

async function management<T>(
  grant: SupabaseGrant,
  path: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${grant.accessToken}`,
      ...(init?.body instanceof FormData ? {} : { "content-type": "application/json" }),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  })
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const message =
      (data && typeof data === "object" && "message" in data && typeof (data as { message: unknown }).message === "string"
        ? (data as { message: string }).message
        : null) ||
      (data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
        ? (data as { error: string }).error
        : null) ||
      `Supabase answered ${response.status}.`
    throw new PowerProviderError(message, response.status >= 400 && response.status < 600 ? response.status : 502)
  }
  return data as T
}

export async function requireConnectedSupabase(projectId: string) {
  const row = await getPowerRow(projectId, "supabase")
  if (!row || row.state !== "connected") {
    throw new PowerProviderError("Connect Supabase Power first.", 400)
  }
  const config = (row.config ?? {}) as Record<string, string>
  const projectRef = config.projectRef?.trim()
  if (!projectRef) throw new PowerProviderError("Supabase Power has no project bound yet.", 400)
  const grant = await ensureFreshSupabaseGrant(projectId, row)
  if (!grant) throw new PowerProviderError("Supabase MCP isn't connected. Connect again.", 400)
  return { row, grant, projectRef, config }
}

export async function listSupabaseSecretNames(projectId: string): Promise<SupabaseSecretName[]> {
  const { grant, projectRef } = await requireConnectedSupabase(projectId)
  const secrets = await management<Array<{ name?: string; updated_at?: string }>>(
    grant,
    `/projects/${encodeURIComponent(projectRef)}/secrets`
  )
  return (Array.isArray(secrets) ? secrets : [])
    .map((secret) => ({
      name: typeof secret.name === "string" ? secret.name : "",
      updatedAt: typeof secret.updated_at === "string" ? secret.updated_at : null,
    }))
    .filter((secret) => secret.name && !secret.name.startsWith("SUPABASE_"))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function normalizeExternalSecretName(value: unknown): string | null {
  if (typeof value !== "string") return null
  const name = value.trim().toUpperCase()
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(name)) return null
  if (name.startsWith("SUPABASE_")) return null
  return name
}

export async function upsertSupabaseSecret(
  projectId: string,
  input: { name: string; value: string }
) {
  const name = normalizeExternalSecretName(input.name)
  if (!name) throw new PowerProviderError("Use an uppercase name like OPENWEATHER_API_KEY.")
  const value = typeof input.value === "string" ? input.value.trim() : ""
  if (!value) throw new PowerProviderError("Paste the API key value.")
  if (value.length > 8192) throw new PowerProviderError("That key is too long.")

  const { grant, projectRef } = await requireConnectedSupabase(projectId)
  await management(grant, `/projects/${encodeURIComponent(projectRef)}/secrets`, {
    method: "POST",
    body: JSON.stringify([{ name, value }]),
  })
  await ensureDreameraExternalFunction(projectId).catch((error) => {
    console.error("Deploying dreamera-external after secret failed", error)
  })
  return { name }
}

export async function deleteSupabaseSecret(projectId: string, nameInput: string) {
  const name = normalizeExternalSecretName(nameInput)
  if (!name) throw new PowerProviderError("Invalid secret name.")
  const { grant, projectRef } = await requireConnectedSupabase(projectId)
  await management(grant, `/projects/${encodeURIComponent(projectRef)}/secrets`, {
    method: "DELETE",
    body: JSON.stringify([name]),
  })
  return true
}

export async function ensureDreameraExternalFunction(projectId: string) {
  const { grant, projectRef, config } = await requireConnectedSupabase(projectId)
  const form = new FormData()
  form.append(
    "metadata",
    JSON.stringify({
      name: "Dreamera External API",
      entrypoint_path: "index.ts",
      verify_jwt: true,
    })
  )
  form.append("file", new Blob([DREAMERA_EXTERNAL_FUNCTION_SOURCE], { type: "application/typescript" }), "index.ts")

  const response = await fetch(
    `${API}/projects/${encodeURIComponent(projectRef)}/functions/deploy?slug=${encodeURIComponent(DREAMERA_EXTERNAL_FUNCTION_SLUG)}`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${grant.accessToken}` },
      body: form,
      cache: "no-store",
    }
  )
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const message =
      (data && typeof data === "object" && typeof (data as { message?: unknown }).message === "string"
        ? (data as { message: string }).message
        : null) || `Couldn't deploy the Dreamera external API function (${response.status}).`
    throw new PowerProviderError(message, 502)
  }

  return {
    slug: DREAMERA_EXTERNAL_FUNCTION_SLUG,
    projectUrl: config.projectUrl,
    functionUrl: config.projectUrl
      ? `${config.projectUrl.replace(/\/$/, "")}/functions/v1/${DREAMERA_EXTERNAL_FUNCTION_SLUG}`
      : null,
  }
}

export function secretsDashboardUrl(projectRef: string) {
  return `https://supabase.com/dashboard/project/${encodeURIComponent(projectRef)}/settings/functions`
}

export function supabaseAuthUsersDashboardUrl(projectRef: string) {
  return `https://supabase.com/dashboard/project/${encodeURIComponent(projectRef)}/auth/users`
}

export type SupabaseAuthUserRow = {
  id: string
  email: string | null
  createdAt: string | null
  lastSignInAt: string | null
}

/**
 * Lists Auth users for the bound Supabase project (server-only).
 * Uses the project's service_role key from the Management API — never returned to the browser.
 */
export async function listSupabaseAuthUsers(
  projectId: string,
  opts?: { page?: number; perPage?: number }
): Promise<SupabaseAuthUserRow[]> {
  const { grant, projectRef, config } = await requireConnectedSupabase(projectId)
  const page = Math.max(1, Math.floor(opts?.page ?? 1))
  const perPage = Math.min(100, Math.max(1, Math.floor(opts?.perPage ?? 50)))

  const keys = await management<Array<{ name?: string; api_key?: string; type?: string }>>(
    grant,
    `/projects/${encodeURIComponent(projectRef)}/api-keys`
  )
  const service =
    (Array.isArray(keys) ? keys : []).find((key) => {
      const name = String(key.name ?? key.type ?? "").toLowerCase()
      return name.includes("service_role") || name === "service_role"
    }) ?? null
  const serviceRole = typeof service?.api_key === "string" ? service.api_key.trim() : ""
  if (!serviceRole) {
    throw new PowerProviderError("Couldn't read the Supabase service role key for Auth users.", 502)
  }

  const projectUrl = (config.projectUrl || `https://${projectRef}.supabase.co`).replace(/\/$/, "")
  const response = await fetch(
    `${projectUrl}/auth/v1/admin/users?page=${page}&per_page=${perPage}`,
    {
      headers: {
        authorization: `Bearer ${serviceRole}`,
        apikey: serviceRole,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    }
  )
  const data = (await response.json().catch(() => null)) as {
    users?: Array<{
      id?: string
      email?: string | null
      created_at?: string | null
      last_sign_in_at?: string | null
    }>
    message?: string
    error?: string
  } | null
  if (!response.ok) {
    throw new PowerProviderError(
      (typeof data?.message === "string" && data.message) ||
        (typeof data?.error === "string" && data.error) ||
        `Supabase Auth answered ${response.status}.`,
      response.status >= 400 && response.status < 600 ? response.status : 502
    )
  }

  const users = Array.isArray(data?.users) ? data.users : []
  return users
    .map((user) => ({
      id: String(user.id ?? ""),
      email: typeof user.email === "string" && user.email ? user.email : null,
      createdAt: typeof user.created_at === "string" ? user.created_at : null,
      lastSignInAt: typeof user.last_sign_in_at === "string" ? user.last_sign_in_at : null,
    }))
    .filter((user) => user.id)
}

export type SupabaseOrganization = { id: string; slug: string; name: string }

export async function listSupabaseOrganizations(grant: SupabaseGrant): Promise<SupabaseOrganization[]> {
  const orgs = await management<Array<{ id?: string; slug?: string; name?: string }>>(grant, "/organizations")
  return (Array.isArray(orgs) ? orgs : [])
    .map((org) => ({
      id: String(org.id ?? org.slug ?? ""),
      slug: String(org.slug ?? ""),
      name: String(org.name ?? org.slug ?? ""),
    }))
    .filter((org) => org.slug)
}

/** Creates a Supabase project via the Management API, then returns its ref. */
export async function createSupabaseProject(
  grant: SupabaseGrant,
  input: { name: string; organizationSlug: string; region?: string; dbPass?: string }
) {
  const name = input.name.trim()
  const organizationSlug = input.organizationSlug.trim()
  if (!name) throw new PowerProviderError("Enter a project name.")
  if (!organizationSlug) throw new PowerProviderError("Pick a Supabase organization.")

  const dbPass =
    input.dbPass?.trim() ||
    `Dr${randomPassword()}!` // Meets typical complexity rules without asking the person for a DB password.

  const created = await management<{ id?: string; ref?: string; name?: string; region?: string }>(
    grant,
    "/projects",
    {
      method: "POST",
      body: JSON.stringify({
        name,
        organization_slug: organizationSlug,
        db_pass: dbPass,
        ...(input.region?.trim() ? { region: input.region.trim() } : {}),
      }),
    }
  )

  const ref = String(created?.ref ?? created?.id ?? "").trim()
  if (!ref) throw new PowerProviderError("Supabase created the project but didn't return a ref.")
  return {
    ref,
    name: String(created?.name ?? name),
    region: typeof created?.region === "string" ? created.region : input.region ?? null,
  }
}

function randomPassword() {
  const bytes = new Uint8Array(18)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}
