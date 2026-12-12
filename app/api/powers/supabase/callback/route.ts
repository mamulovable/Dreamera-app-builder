import { timingSafeEqual } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"
import { and, eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { appReturnOrigin } from "@/lib/cloudhike/client"
import { ensureProjectSchema } from "@/lib/db-schema"
import type { PowerConnectResult } from "@/lib/powers/protocol"
import { upsertPower } from "@/lib/powers/store"
import {
  exchangeSupabaseCode,
  SUPABASE_MCP_URL,
  SUPABASE_POWER_STATE_COOKIE,
  supabaseCallbackUrl,
  unsealPendingOAuth,
} from "@/lib/powers/supabase/oauth"
import { listSupabaseProjects } from "@/lib/powers/supabase/mcp"
import { getCurrentUser } from "@/lib/session"

function sameState(a: string, b: string) {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

/** Where Supabase MCP OAuth returns the browser after consent. */
export async function GET(request: NextRequest) {
  const appUrl = appReturnOrigin(request.nextUrl.origin)
  const pending = unsealPendingOAuth(request.cookies.get(SUPABASE_POWER_STATE_COOKIE)?.value ?? "")
  const state = request.nextUrl.searchParams.get("state")

  const back = (path: string) => {
    const response = NextResponse.redirect(new URL(path, appUrl))
    response.cookies.delete({ name: SUPABASE_POWER_STATE_COOKIE, path: "/api/powers/supabase" })
    return response
  }

  if (!pending || !state || !sameState(pending.state, state)) return back("/")

  const finish = (result: PowerConnectResult) =>
    back(`/workspace/${pending.projectId}?power=supabase&result=${result}`)

  const user = await getCurrentUser().catch(() => null)
  if (!user) return back("/")

  await ensureProjectSchema()
  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, pending.projectId), eq(projects.userId, user.id)))
  if (!project) return back("/")

  if (request.nextUrl.searchParams.get("error")) return finish("denied")
  const code = request.nextUrl.searchParams.get("code")
  if (!code) return finish("error")

  try {
    const tokens = await exchangeSupabaseCode({
      code,
      redirectUri: supabaseCallbackUrl(request.nextUrl.origin),
      clientId: pending.clientId,
      clientSecret: pending.clientSecret,
      codeVerifier: pending.codeVerifier,
    })

    const grant = {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
      clientId: pending.clientId,
      clientSecret: pending.clientSecret,
      mcpUrl: SUPABASE_MCP_URL,
    }

    // Prefer auto-binding when there's exactly one project.
    const projectsList = await listSupabaseProjects(grant).catch((error) => {
      console.error("Listing Supabase projects after OAuth failed", error)
      return null
    })
    if (projectsList === null) {
      await upsertPower(project.id, "supabase", {
        state: "needs_project",
        grant,
        config: {},
        error: "Signed in to Supabase, but listing projects failed. Open Powers and try picking a project again.",
      })
      return finish("needs_project")
    }
    if (projectsList.length === 1) {
      const { bindSupabaseProject } = await import("@/lib/powers/supabase/mcp")
      const selected = projectsList[0]
      const bound = await bindSupabaseProject(grant, selected.ref)
      await upsertPower(project.id, "supabase", {
        state: "connected",
        grant,
        config: {
          projectRef: bound.projectRef,
          projectUrl: bound.projectUrl,
          anonKey: bound.anonKey,
          projectName: selected.name,
          ...(selected.region ? { region: selected.region } : {}),
        },
        error: null,
      })
      const { ensureDreameraExternalFunction } = await import("@/lib/powers/supabase/management")
      await ensureDreameraExternalFunction(project.id).catch((error) => {
        console.error("Auto-deploy dreamera-external failed", error)
      })
      return finish("connected")
    }
    if (projectsList.length === 0) {
      await upsertPower(project.id, "supabase", {
        state: "error",
        grant,
        config: {},
        error: "No Supabase projects on this account. Create one in Supabase, then connect again.",
      })
      return finish("error")
    }

    await upsertPower(project.id, "supabase", {
      state: "needs_project",
      grant,
      config: {},
      error: null,
    })
    return finish("needs_project")
  } catch (error) {
    console.error("Connecting Supabase Power failed", error)
    await upsertPower(pending.projectId, "supabase", {
      state: "error",
      error: error instanceof Error ? error.message : "Couldn't connect Supabase.",
    }).catch(() => {})
    return finish("error")
  }
}
