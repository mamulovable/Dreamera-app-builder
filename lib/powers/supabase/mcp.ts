// Narrow Supabase MCP calls for Powers. The builder agent never sees these tools raw.

import { MCPServerStreamableHttp } from "@openai/agents"

import {
  readSupabaseGrant,
  upsertPower,
  type SupabaseGrant,
  type PowerRow,
} from "@/lib/powers/store"
import { refreshSupabaseToken, SUPABASE_MCP_URL } from "@/lib/powers/supabase/oauth"

export type SupabaseProjectOption = {
  id: string
  name: string
  ref: string
  region: string | null
}

function textFromToolResult(result: { content: { type: string; text?: string }[]; isError?: boolean }) {
  const text = result.content
    .map((part) => (part.type === "text" ? String(part.text ?? "") : ""))
    .join("\n")
    .trim()
  if (result.isError) throw new Error(text || "Supabase MCP tool failed.")
  return text
}

function parseJsonLoose(text: string) {
  try {
    return JSON.parse(text) as unknown
  } catch {
    const start = text.indexOf("{")
    const arrayStart = text.indexOf("[")
    const from =
      start === -1 ? arrayStart : arrayStart === -1 ? start : Math.min(start, arrayStart)
    if (from < 0) return null
    const endObj = text.lastIndexOf("}")
    const endArr = text.lastIndexOf("]")
    const end = Math.max(endObj, endArr)
    if (end <= from) return null
    try {
      return JSON.parse(text.slice(from, end + 1)) as unknown
    } catch {
      return null
    }
  }
}

async function withMcp<T>(grant: SupabaseGrant, projectRef: string | null, use: (server: MCPServerStreamableHttp) => Promise<T>) {
  const url = projectRef
    ? `${SUPABASE_MCP_URL}?project_ref=${encodeURIComponent(projectRef)}`
    : SUPABASE_MCP_URL
  const server = new MCPServerStreamableHttp({
    name: "supabase",
    url,
    requestInit: { headers: { authorization: `Bearer ${grant.accessToken}` } },
  })
  await server.connect()
  try {
    return await use(server)
  } finally {
    await server.close().catch(() => {})
  }
}

async function callTool(server: MCPServerStreamableHttp, tool: string, args: Record<string, unknown> = {}) {
  const result = await server.callToolResult(tool, args)
  return textFromToolResult(result)
}

export async function ensureFreshSupabaseGrant(projectId: string, row: PowerRow): Promise<SupabaseGrant | null> {
  const grant = readSupabaseGrant(row)
  if (!grant) return null
  const expiresSoon = grant.expiresAt != null && grant.expiresAt < Date.now() + 60_000
  if (!expiresSoon || !grant.refreshToken) return grant

  try {
    const tokens = await refreshSupabaseToken({
      refreshToken: grant.refreshToken,
      clientId: grant.clientId,
      clientSecret: grant.clientSecret,
    })
    const next: SupabaseGrant = {
      ...grant,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken ?? grant.refreshToken,
      expiresAt: tokens.expiresAt,
    }
    await upsertPower(projectId, "supabase", { state: row.state as "needs_project" | "connected" | "error", grant: next })
    return next
  } catch (error) {
    console.error("Refreshing Supabase Power token failed", error)
    return grant
  }
}

export async function listSupabaseProjects(grant: SupabaseGrant): Promise<SupabaseProjectOption[]> {
  return withMcp(grant, null, async (server) => {
    const text = await callTool(server, "list_projects")
    const parsed = parseJsonLoose(text)
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { projects?: unknown }).projects)
        ? ((parsed as { projects: unknown[] }).projects)
        : null
    if (!list) {
      // Some MCP builds return a markdown table; fall back to empty so the UI can show an error.
      throw new Error("Couldn't read your Supabase projects. Reconnect Supabase Power and try again.")
    }
    return list
      .map((item) => {
        if (!item || typeof item !== "object") return null
        const row = item as Record<string, unknown>
        const id = String(row.id ?? row.project_id ?? "")
        const ref = String(row.ref ?? row.project_ref ?? row.id ?? "")
        const name = String(row.name ?? row.project_name ?? (ref || id))
        if (!ref && !id) return null
        return {
          id: id || ref,
          name: name || ref || id,
          ref: ref || id,
          region: typeof row.region === "string" ? row.region : typeof row.region_label === "string" ? row.region_label : null,
        } satisfies SupabaseProjectOption
      })
      .filter((item): item is SupabaseProjectOption => Boolean(item))
  })
}

export async function bindSupabaseProject(grant: SupabaseGrant, projectRef: string) {
  return withMcp(grant, projectRef, async (server) => {
    const urlText = await callTool(server, "get_project_url", { project_id: projectRef }).catch(async () =>
      callTool(server, "get_project_url", { project_ref: projectRef }).catch(() => callTool(server, "get_project_url"))
    )
    const keysText = await callTool(server, "get_publishable_keys", { project_id: projectRef }).catch(async () =>
      callTool(server, "get_publishable_keys", { project_ref: projectRef }).catch(() =>
        callTool(server, "get_publishable_keys")
      )
    )

    const urlParsed = parseJsonLoose(urlText)
    const keysParsed = parseJsonLoose(keysText)

    let projectUrl =
      (typeof urlParsed === "string" && urlParsed) ||
      (urlParsed && typeof urlParsed === "object"
        ? String((urlParsed as { url?: string; project_url?: string; api_url?: string }).url
            ?? (urlParsed as { project_url?: string }).project_url
            ?? (urlParsed as { api_url?: string }).api_url
            ?? "")
        : "") ||
      (urlText.match(/https:\/\/[a-z0-9-]+\.supabase\.co/i)?.[0] ?? "")

    let anonKey = ""
    if (Array.isArray(keysParsed)) {
      const anon = keysParsed.find((item) => {
        if (!item || typeof item !== "object") return false
        const row = item as Record<string, unknown>
        const name = String(row.name ?? row.type ?? row.api_key_type ?? "").toLowerCase()
        return name.includes("anon") || name.includes("publishable")
      }) as Record<string, unknown> | undefined
      anonKey = String(anon?.api_key ?? anon?.key ?? anon?.value ?? "")
    } else if (keysParsed && typeof keysParsed === "object") {
      const row = keysParsed as Record<string, unknown>
      anonKey = String(row.anon_key ?? row.anon ?? row.publishable_key ?? row.api_key ?? "")
    }
    if (!anonKey) {
      const match = keysText.match(/sb_publishable_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/)
      anonKey = match?.[0] ?? ""
    }

    if (!projectUrl) throw new Error("Supabase didn't return a project URL.")
    if (!anonKey) throw new Error("Supabase didn't return a publishable/anon key.")

    return {
      projectRef,
      projectUrl: projectUrl.replace(/\/$/, ""),
      anonKey,
    }
  })
}
