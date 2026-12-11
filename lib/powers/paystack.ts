import { PowerProviderError } from "@/lib/powers/errors"
import {
  getPowerRow,
  readPaystackCredentials,
  type PaystackCredentials,
} from "@/lib/powers/store"

export async function getConnectedPaystack(projectId: string): Promise<PaystackCredentials> {
  const row = await getPowerRow(projectId, "paystack")
  if (!row || row.state !== "connected") {
    throw new PowerProviderError("Paystack Power isn't connected for this app.", 404)
  }
  const credentials = readPaystackCredentials(row)
  if (!credentials?.secretKey || !credentials.publicKey) {
    throw new PowerProviderError("Paystack Power is missing credentials. Connect it again.", 400)
  }
  return credentials
}

export function validatePaystackConnect(body: {
  secretKey?: unknown
  publicKey?: unknown
}): PaystackCredentials {
  const secretKey = typeof body.secretKey === "string" ? body.secretKey.trim() : ""
  const publicKey = typeof body.publicKey === "string" ? body.publicKey.trim() : ""
  if (!/^sk_(test|live)_/.test(secretKey)) {
    throw new PowerProviderError("Paste a Paystack secret key that starts with sk_test_ or sk_live_.")
  }
  if (!/^pk_(test|live)_/.test(publicKey)) {
    throw new PowerProviderError("Paste a Paystack public key that starts with pk_test_ or pk_live_.")
  }
  const secretMode = secretKey.startsWith("sk_live_") ? "live" : "test"
  const publicMode = publicKey.startsWith("pk_live_") ? "live" : "test"
  if (secretMode !== publicMode) {
    throw new PowerProviderError("Secret key and public key must both be test or both be live.")
  }
  return { secretKey, publicKey }
}

/** Amount is in the smallest currency unit (kobo for NGN, pesewas for GHS, cents for USD). */
export async function initializePaystackPayment(
  projectId: string,
  input: { email: string; amount: number; currency?: string; reference?: string; callbackUrl?: string; metadata?: Record<string, unknown> }
) {
  const credentials = await getConnectedPaystack(projectId)
  const email = input.email?.trim()
  if (!email?.includes("@")) throw new PowerProviderError("A valid customer email is required.")
  if (!Number.isFinite(input.amount) || input.amount < 100) {
    throw new PowerProviderError("Amount must be at least 100 in the smallest currency unit.")
  }

  const response = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      authorization: `Bearer ${credentials.secretKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      email,
      amount: Math.round(input.amount),
      ...(input.currency ? { currency: input.currency.toUpperCase() } : {}),
      ...(input.reference ? { reference: input.reference } : {}),
      ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
    }),
    cache: "no-store",
  })
  const data = (await response.json().catch(() => null)) as {
    status?: boolean
    message?: string
    data?: { authorization_url?: string; access_code?: string; reference?: string }
  } | null
  if (!response.ok || !data?.status || !data.data?.authorization_url) {
    throw new PowerProviderError(data?.message || `Paystack answered ${response.status}.`, 502)
  }
  return {
    authorizationUrl: data.data.authorization_url,
    accessCode: data.data.access_code ?? null,
    reference: data.data.reference ?? null,
    publicKey: credentials.publicKey,
  }
}

export async function verifyPaystackPayment(projectId: string, reference: string) {
  const credentials = await getConnectedPaystack(projectId)
  const ref = reference?.trim()
  if (!ref) throw new PowerProviderError("Payment reference is required.")

  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(ref)}`, {
    headers: { authorization: `Bearer ${credentials.secretKey}` },
    cache: "no-store",
  })
  const data = (await response.json().catch(() => null)) as {
    status?: boolean
    message?: string
    data?: {
      status?: string
      amount?: number
      currency?: string
      reference?: string
      paid_at?: string | null
      customer?: { email?: string }
    }
  } | null
  if (!response.ok || !data?.status || !data.data) {
    throw new PowerProviderError(data?.message || `Paystack answered ${response.status}.`, 502)
  }
  return {
    status: data.data.status ?? "unknown",
    amount: data.data.amount ?? null,
    currency: data.data.currency ?? null,
    reference: data.data.reference ?? ref,
    paidAt: data.data.paid_at ?? null,
    customerEmail: data.data.customer?.email ?? null,
  }
}
