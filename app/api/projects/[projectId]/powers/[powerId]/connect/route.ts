import { randomBytes } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"
import { and, eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { ensureProjectSchema } from "@/lib/db-schema"
import { validateBrevoConnect } from "@/lib/powers/brevo"
import { validatePaystackConnect } from "@/lib/powers/paystack"
import { PowerProviderError } from "@/lib/powers/errors"
import { validateResendConnect } from "@/lib/powers/resend"
import { isPowerId, type PowerId } from "@/lib/powers/protocol"
import { getPowerRow, upsertPower, listPowerStatuses, type SupabaseGrant } from "@/lib/powers/store"
import {
  assertSupabaseMcpResource,
  createPkce,
  registerSupabaseOAuthClient,
  sealPendingOAuth,
  SUPABASE_MCP_URL,
  SUPABASE_POWER_STATE_COOKIE,
  SUPABASE_POWER_STATE_MAX_AGE,
  supabaseAuthorizeUrl,
  supabaseCallbackUrl,
} from "@/lib/powers/supabase/oauth"
import {
  bindSupabaseProject,
  ensureFreshSupabaseGrant,
  listSupabaseProjects,
} from "@/lib/powers/supabase/mcp"
import {
  createSupabaseProject,
  listSupabaseOrganizations,
} from "@/lib/powers/supabase/management"
import { getCurrentUser } from "@/lib/session"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status })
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

/** Starts Supabase MCP OAuth (browser redirect). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string; powerId: string }> }) {
  const { projectId, powerId } = await params
  if (!isPowerId(powerId) || powerId !== "supabase") {
    return error("Only Supabase uses the MCP OAuth redirect. Use POST to connect Resend, Brevo, or Paystack.", 400)
  }

  const { failure, project } = await ownedProject(projectId)
  if (failure) return failure

  try {
    await assertSupabaseMcpResource()
    const redirectUri = supabaseCallbackUrl(request.nextUrl.origin)
    const { clientId, clientSecret } = await registerSupabaseOAuthClient(redirectUri)
    const { codeVerifier, codeChallenge } = createPkce()
    const state = randomBytes(24).toString("hex")
    const authorize = supabaseAuthorizeUrl({ clientId, redirectUri, state, codeChallenge })

    const response = NextResponse.redirect(authorize.toString())
    response.cookies.set(
      SUPABASE_POWER_STATE_COOKIE,
      sealPendingOAuth({ state, projectId: project.id, clientId, clientSecret, codeVerifier }),
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/api/powers/supabase",
        maxAge: SUPABASE_POWER_STATE_MAX_AGE,
      }
    )
    return response
  } catch (cause) {
    console.error("Starting Supabase Power connect failed", cause)
    return NextResponse.redirect(new URL(`/workspace/${projectId}?power=supabase&result=error`, request.url))
  }
}

/**
 * Dreamera MCP connect UI for Resend/Brevo/Paystack (credentials POST),
 * or Supabase project binding after OAuth (`{ projectRef }`).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string; powerId: string }> }) {
  const { projectId, powerId: rawPowerId } = await params
  if (!isPowerId(rawPowerId)) return error("Unknown Power.", 404)
  const powerId = rawPowerId as PowerId

  const { failure, project } = await ownedProject(projectId)
  if (failure) return failure

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return error("Send a JSON body.", 400)

  try {
    if (powerId === "resend") {
      const credentials = validateResendConnect(body)
      await upsertPower(project.id, "resend", {
        state: "connected",
        credentials,
        config: { fromEmail: credentials.fromEmail },
        error: null,
      })
    } else if (powerId === "brevo") {
      const credentials = validateBrevoConnect(body)
      await upsertPower(project.id, "brevo", {
        state: "connected",
        credentials,
        config: {
          fromEmail: credentials.fromEmail,
          ...(credentials.fromName ? { fromName: credentials.fromName } : {}),
        },
        error: null,
      })
    } else if (powerId === "paystack") {
      const credentials = validatePaystackConnect(body)
      await upsertPower(project.id, "paystack", {
        state: "connected",
        credentials,
        config: { publicKey: credentials.publicKey },
        error: null,
      })
    } else if (powerId === "supabase") {
      const row = await getPowerRow(project.id, "supabase")
      if (!row) return error("Connect Supabase MCP first.", 400)
      const grant = await ensureFreshSupabaseGrant(project.id, row)
      if (!grant) return error("Supabase MCP isn't connected. Connect again.", 400)

      const action = typeof body.action === "string" ? body.action.trim() : ""
      let projectRef = typeof body.projectRef === "string" ? body.projectRef.trim() : ""
      let projectName: string | null = null
      let projectRegion: string | null = null

      if (action === "create") {
        const name = typeof body.name === "string" ? body.name.trim() : ""
        const organizationSlug =
          typeof body.organizationSlug === "string" ? body.organizationSlug.trim() : ""
        const region = typeof body.region === "string" ? body.region.trim() : ""
        const created = await createSupabaseProject(grant, {
          name,
          organizationSlug,
          ...(region ? { region } : {}),
        })
        projectRef = created.ref
        projectName = created.name
        projectRegion = created.region
      } else if (!projectRef) {
        return error("Pick a Supabase project.", 400)
      }

      if (!projectName) {
        const projectsList = await listSupabaseProjects(grant)
        const selected = projectsList.find((item) => item.ref === projectRef || item.id === projectRef)
        if (!selected && action !== "create") {
          return error("That Supabase project wasn't found on this account.", 404)
        }
        projectName = selected?.name ?? projectName
        projectRegion = selected?.region ?? projectRegion
      }

      const bound = await bindSupabaseProjectWithRetry(grant, projectRef)
      await upsertPower(project.id, "supabase", {
        state: "connected",
        grant,
        config: {
          projectRef: bound.projectRef,
          projectUrl: bound.projectUrl,
          anonKey: bound.anonKey,
          projectName: projectName ?? projectRef,
          ...(projectRegion ? { region: projectRegion } : {}),
        },
        error: null,
      })
      const { ensureDreameraExternalFunction } = await import("@/lib/powers/supabase/management")
      await ensureDreameraExternalFunction(project.id).catch((error) => {
        console.error("Auto-deploy dreamera-external failed", error)
      })
    }

    return NextResponse.json({ powers: await listPowerStatuses(project.id) })
  } catch (cause) {
    if (cause instanceof PowerProviderError) return error(cause.message, cause.status)
    console.error(`Connecting ${powerId} Power failed`, cause)
    return error(cause instanceof Error ? cause.message : "Couldn't connect that Power.", 500)
  }
}

/** Lists Supabase projects after MCP OAuth, before the user picks one. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ projectId: string; powerId: string }> }) {
  const { projectId, powerId } = await params
  if (powerId !== "supabase") return error("Only Supabase lists remote projects.", 400)

  const { failure, project } = await ownedProject(projectId)
  if (failure) return failure

  const row = await getPowerRow(project.id, "supabase")
  if (!row || (row.state !== "needs_project" && row.state !== "connected")) {
    return error("Connect Supabase MCP first.", 400)
  }

  try {
    const grant = await ensureFreshSupabaseGrant(project.id, row)
    if (!grant) return error("Supabase MCP isn't connected. Connect again.", 400)
    const [projectsList, organizations] = await Promise.all([
      listSupabaseProjects(grant),
      listSupabaseOrganizations(grant).catch(() => []),
    ])
    return NextResponse.json({
      projects: projectsList,
      organizations,
      mcpUrl: SUPABASE_MCP_URL,
    })
  } catch (cause) {
    console.error("Listing Supabase projects failed", cause)
    return error(cause instanceof Error ? cause.message : "Couldn't list Supabase projects.", 500)
  }
}

/** New projects often take a moment before API keys are ready. */
async function bindSupabaseProjectWithRetry(grant: SupabaseGrant, projectRef: string) {
  let lastError: unknown
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await bindSupabaseProject(grant, projectRef)
    } catch (cause) {
      lastError = cause
      await new Promise((resolve) => setTimeout(resolve, 2500))
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new PowerProviderError(
        "Project was created, but it isn't ready yet. Wait a moment and select it from the list."
      )
}
