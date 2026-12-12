// Types shared by Powers (server) and the workspace (client). Credentials never leave the server.

export const POWER_IDS = ["supabase", "resend", "brevo", "paystack"] as const
export type PowerId = (typeof POWER_IDS)[number]

export const POWER_STATES = ["disconnected", "needs_project", "connected", "error"] as const
export type PowerState = (typeof POWER_STATES)[number]

export const POWER_CONNECT_KINDS = ["supabase_mcp", "dreamera_mcp"] as const
export type PowerConnectKind = (typeof POWER_CONNECT_KINDS)[number]

export const POWER_CONNECT_RESULTS = ["connected", "denied", "error", "needs_project"] as const
export type PowerConnectResult = (typeof POWER_CONNECT_RESULTS)[number]

/** Safe fields shown in the Powers dialog and to the agent. */
export type PowerStatus = {
  id: PowerId
  name: string
  shortName: string
  description: string
  category: "database" | "email" | "payments"
  connectKind: PowerConnectKind
  state: PowerState
  /** Short label for the connected account/project, e.g. project ref or from-email. */
  summary: string | null
  dashboardUrl: string | null
  error: string | null
  /** Public config the generated app may need (never secrets). */
  publicConfig: Record<string, string> | null
}

export function isPowerId(value: unknown): value is PowerId {
  return typeof value === "string" && (POWER_IDS as readonly string[]).includes(value)
}

export function isPowerConnected(status: Pick<PowerStatus, "state">) {
  return status.state === "connected"
}
