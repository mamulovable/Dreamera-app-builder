import type { PowerConnectKind, PowerId } from "@/lib/powers/protocol"

export type PowerDefinition = {
  id: PowerId
  name: string
  shortName: string
  description: string
  category: "database" | "email" | "payments"
  connectKind: PowerConnectKind
  /** What Connect asks for on Dreamera's MCP UI (not used for Supabase OAuth). */
  fields?: { key: string; label: string; placeholder: string; secret?: boolean; hint?: string }[]
  docsUrl: string
  dashboardUrl?: string
}

export const POWER_CATALOG: Record<PowerId, PowerDefinition> = {
  supabase: {
    id: "supabase",
    name: "Supabase",
    shortName: "Supabase",
    description: "Postgres database, auth, and storage from your Supabase project via Supabase MCP.",
    category: "database",
    connectKind: "supabase_mcp",
    docsUrl: "https://supabase.com/docs/guides/ai-tools/mcp",
    dashboardUrl: "https://supabase.com/dashboard",
  },
  resend: {
    id: "resend",
    name: "Resend",
    shortName: "Resend",
    description: "Send transactional email from this app (receipts, invites, notifications).",
    category: "email",
    connectKind: "dreamera_mcp",
    docsUrl: "https://resend.com/docs/dashboard/api-keys/introduction",
    dashboardUrl: "https://resend.com/api-keys",
    fields: [
      {
        key: "apiKey",
        label: "API key",
        placeholder: "re_…",
        secret: true,
        hint: "Create an API key in the Resend dashboard, then paste it here.",
      },
      {
        key: "fromEmail",
        label: "From email",
        placeholder: "onboarding@resend.dev",
        hint: "Must be a verified domain in Resend, or use onboarding@resend.dev while testing.",
      },
    ],
  },
  brevo: {
    id: "brevo",
    name: "Brevo",
    shortName: "Brevo",
    description:
      "Email your app’s customers from App Ops (and from the app). Start with a verified sender — full domain auth optional later.",
    category: "email",
    connectKind: "dreamera_mcp",
    docsUrl: "https://developers.brevo.com/docs/getting-started",
    dashboardUrl: "https://app.brevo.com/settings/keys/api",
    fields: [
      {
        key: "apiKey",
        label: "API key",
        placeholder: "xkeysib-…",
        secret: true,
        hint: "Brevo → SMTP & API → API Keys. Create a key, then paste it here.",
      },
      {
        key: "fromEmail",
        label: "From email",
        placeholder: "you@gmail.com",
        hint: "Must be a verified sender in Brevo (code emailed to that address). Domain DNS not required to start.",
      },
      {
        key: "fromName",
        label: "From name",
        placeholder: "Your app",
        hint: "Display name people see in their inbox.",
      },
    ],
  },
  paystack: {
    id: "paystack",
    name: "Paystack",
    shortName: "Paystack",
    description: "Accept card and mobile-money payments with Paystack checkout.",
    category: "payments",
    connectKind: "dreamera_mcp",
    docsUrl: "https://paystack.com/docs/api/",
    dashboardUrl: "https://dashboard.paystack.com/#/settings/developer",
    fields: [
      {
        key: "secretKey",
        label: "Secret key",
        placeholder: "sk_test_… or sk_live_…",
        secret: true,
        hint: "From Paystack → Settings → API Keys & Webhooks. Never share this in chat.",
      },
      {
        key: "publicKey",
        label: "Public key",
        placeholder: "pk_test_… or pk_live_…",
        hint: "Safe to ship in the app. Used to open Paystack checkout.",
      },
    ],
  },
}

export const POWER_LIST = Object.values(POWER_CATALOG)
