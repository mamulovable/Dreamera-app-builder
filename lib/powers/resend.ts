import { PowerProviderError } from "@/lib/powers/errors"
import {
  getPowerRow,
  readResendCredentials,
  type ResendCredentials,
} from "@/lib/powers/store"

export { PowerProviderError }

export async function getConnectedResend(projectId: string): Promise<ResendCredentials> {
  const row = await getPowerRow(projectId, "resend")
  if (!row || row.state !== "connected") {
    throw new PowerProviderError("Resend Power isn't connected for this app.", 404)
  }
  const credentials = readResendCredentials(row)
  if (!credentials?.apiKey || !credentials.fromEmail) {
    throw new PowerProviderError("Resend Power is missing credentials. Connect it again.", 400)
  }
  return credentials
}

export async function sendResendEmail(
  projectId: string,
  input: { to: string | string[]; subject: string; text?: string; html?: string; from?: string }
) {
  const credentials = await getConnectedResend(projectId)
  const to = Array.isArray(input.to) ? input.to : [input.to]
  if (to.length === 0 || to.some((address) => !address.includes("@"))) {
    throw new PowerProviderError("Send at least one valid email address.")
  }
  if (!input.subject?.trim()) throw new PowerProviderError("Subject is required.")
  if (!input.text?.trim() && !input.html?.trim()) {
    throw new PowerProviderError("Provide text or html for the email body.")
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${credentials.apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: input.from?.trim() || credentials.fromEmail,
      to,
      subject: input.subject.trim(),
      ...(input.text?.trim() ? { text: input.text } : {}),
      ...(input.html?.trim() ? { html: input.html } : {}),
    }),
    cache: "no-store",
  })
  const data = (await response.json().catch(() => null)) as { id?: string; message?: string; name?: string } | null
  if (!response.ok) {
    throw new PowerProviderError(data?.message || data?.name || `Resend answered ${response.status}.`, 502)
  }
  return { id: data?.id ?? null }
}

export function validateResendConnect(body: { apiKey?: unknown; fromEmail?: unknown }): ResendCredentials {
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : ""
  const fromEmail = typeof body.fromEmail === "string" ? body.fromEmail.trim() : ""
  if (!apiKey.startsWith("re_")) throw new PowerProviderError("Paste a Resend API key that starts with re_.")
  if (!fromEmail.includes("@")) throw new PowerProviderError("Enter a valid from email.")
  return { apiKey, fromEmail }
}
