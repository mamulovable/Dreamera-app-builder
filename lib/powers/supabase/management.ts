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
