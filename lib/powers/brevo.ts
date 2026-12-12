import { PowerProviderError } from "@/lib/powers/errors"
import {
  getPowerRow,
  readBrevoCredentials,
  type BrevoCredentials,
} from "@/lib/powers/store"

export { PowerProviderError }

export async function getConnectedBrevo(projectId: string): Promise<BrevoCredentials> {
  const row = await getPowerRow(projectId, "brevo")
  if (!row || row.state !== "connected") {
    throw new PowerProviderError("Brevo Power isn't connected for this app.", 404)
  }
  const credentials = readBrevoCredentials(row)
  if (!credentials?.apiKey || !credentials.fromEmail) {
    throw new PowerProviderError("Brevo Power is missing credentials. Connect it again.", 400)
  }
  return credentials
}

export async function sendBrevoEmail(
  projectId: string,
  input: {
    to: string | string[]
    subject: string
    text?: string
    html?: string
    from?: string
    fromName?: string
  }
) {
  const credentials = await getConnectedBrevo(projectId)
  const to = (Array.isArray(input.to) ? input.to : [input.to])
    .map((address) => address.trim())
    .filter(Boolean)
  if (to.length === 0 || to.some((address) => !address.includes("@"))) {
    throw new PowerProviderError("Send at least one valid email address.")
  }
  if (!input.subject?.trim()) throw new PowerProviderError("Subject is required.")
  if (!input.text?.trim() && !input.html?.trim()) {
    throw new PowerProviderError("Provide text or html for the email body.")
  }

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": credentials.apiKey,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: {
        email: input.from?.trim() || credentials.fromEmail,
        name: input.fromName?.trim() || credentials.fromName || undefined,
      },
      to: to.map((email) => ({ email })),
      subject: input.subject.trim(),
      ...(input.html?.trim() ? { htmlContent: input.html } : {}),
      ...(input.text?.trim() ? { textContent: input.text } : {}),
      tags: ["dreamera-app"],
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  })
  const data = (await response.json().catch(() => null)) as {
    messageId?: string
    message?: string
    code?: string
  } | null
  if (!response.ok) {
    throw new PowerProviderError(
      data?.message || data?.code || `Brevo answered ${response.status}.`,
      response.status >= 400 && response.status < 600 ? response.status : 502
    )
  }
  return { id: data?.messageId ?? null }
}

/** Broadcast to many addresses one-by-one so one bad address doesn't fail the batch. */
export async function broadcastBrevoEmail(
  projectId: string,
  input: { to: string[]; subject: string; text?: string; html?: string }
) {
  const unique = [...new Set(input.to.map((email) => email.trim().toLowerCase()).filter((email) => email.includes("@")))]
  if (unique.length === 0) throw new PowerProviderError("No valid recipient emails.")
  if (unique.length > 200) throw new PowerProviderError("Broadcast is limited to 200 recipients at a time.")

  let sent = 0
  const failures: { email: string; error: string }[] = []
  for (const email of unique) {
    try {
      await sendBrevoEmail(projectId, {
        to: email,
        subject: input.subject,
        text: input.text,
        html: input.html,
      })
      sent += 1
    } catch (cause) {
      failures.push({
        email,
        error: cause instanceof PowerProviderError ? cause.message : "Send failed.",
      })
    }
  }
  return { sent, failed: failures.length, failures: failures.slice(0, 10), total: unique.length }
}

export function validateBrevoConnect(body: {
  apiKey?: unknown
  fromEmail?: unknown
  fromName?: unknown
}): BrevoCredentials {
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : ""
  const fromEmail = typeof body.fromEmail === "string" ? body.fromEmail.trim() : ""
  const fromName = typeof body.fromName === "string" ? body.fromName.trim() : ""
  if (!apiKey || apiKey.length < 20) throw new PowerProviderError("Paste your Brevo API key.")
  if (!fromEmail.includes("@")) throw new PowerProviderError("Enter a valid from email (verified in Brevo).")
  if (fromName.length > 120) throw new PowerProviderError("From name is too long.")
  return { apiKey, fromEmail, ...(fromName ? { fromName } : {}) }
}
