import { NextResponse, type NextRequest } from "next/server"
import { eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { ensureProjectSchema } from "@/lib/db-schema"
import { PowerProviderError } from "@/lib/powers/errors"
import { initializePaystackPayment, verifyPaystackPayment } from "@/lib/powers/paystack"

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const rates = new Map<string, { count: number; resets: number }>()

function limited(projectId: string, address: string) {
  const now = Date.now()
  if (rates.size > 5_000) rates.clear()
  const key = `${projectId}:${address}`
  const rate = rates.get(key)
  if (!rate || rate.resets <= now) {
    rates.set(key, { count: 1, resets: now + 60_000 })
    return false
  }
  rate.count += 1
  return rate.count > 30
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS })
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  if (!UUID_PATTERN.test(projectId)) return json({ message: "This app isn't available." }, 404)

  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (limited(projectId, address)) return json({ message: "Too many requests. Try again in a minute." }, 429)

  await ensureProjectSchema()
  const [project] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1)
  if (!project) return json({ message: "This app isn't available." }, 404)

  const body = (await request.json().catch(() => null)) as {
    action?: unknown
    email?: unknown
    amount?: unknown
    currency?: unknown
    reference?: unknown
    callbackUrl?: unknown
    metadata?: unknown
  } | null

  const action = body?.action === "verify" ? "verify" : "initialize"

  try {
    if (action === "verify") {
      const result = await verifyPaystackPayment(
        projectId,
        typeof body?.reference === "string" ? body.reference : ""
      )
      return json({ ok: true, ...result })
    }

    const result = await initializePaystackPayment(projectId, {
      email: typeof body?.email === "string" ? body.email : "",
      amount: typeof body?.amount === "number" ? body.amount : Number(body?.amount),
      currency: typeof body?.currency === "string" ? body.currency : undefined,
      reference: typeof body?.reference === "string" ? body.reference : undefined,
      callbackUrl: typeof body?.callbackUrl === "string" ? body.callbackUrl : undefined,
      metadata:
        body?.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)
          ? (body.metadata as Record<string, unknown>)
          : undefined,
    })
    return json({ ok: true, ...result })
  } catch (error) {
    if (error instanceof PowerProviderError) return json({ message: error.message }, error.status)
    console.error("Paystack Power call failed", error)
    return json({ message: "Couldn't complete that Paystack request." }, 502)
  }
}
