import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"

import { and, desc, eq, ne, or } from "drizzle-orm"

import { billingPayments, creditTransactions, db, users } from "@/db"
import { endProPlan, grantPlanCredits } from "@/lib/billing/credits"
import {
  isPaidPlan,
  isPaidPlanId,
  PLANS,
  STARTER_PACK_DAYS,
  STARTER_PACK_ID,
  STARTER_PACK_PRICE_NGN,
  type PaidPlanId,
  type PlanId,
} from "@/lib/plans"

// Bachs hosted checkout for paid NGN subscriptions (Starter / Builder / Pro)
// plus a one-time Starter launch pack (90 days, no auto-renew).
// https://docs.bachs.io/build/use-cases/saas-subscriptions
// Money sent to Bachs is a decimal string. Access follows webhooks, not the redirect.

export class BillingError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message)
  }
}

const ACCESS_STATUSES = new Set(["trialing", "active", "past_due"])

type CheckoutSession = {
  checkout_id?: string
  checkout_url?: string
  status?: string
  payment_status?: string | null
  amount?: string
  currency?: string
  metadata?: Record<string, unknown>
  customer?: { customer_id?: string; id?: string; email?: string; name?: string } | null
  charge?: {
    subscription_id?: string | null
    invoice?: { invoice_id?: string; period_end?: string; subscription_id?: string | null } | null
  } | null
}

type SubscriptionPayload = {
  id?: string
  subscription_id?: string
  product_id?: string
  status?: string
  amount?: string
  currency?: string
  current_period_end?: string | null
  cancel_at_period_end?: boolean
  metadata?: Record<string, unknown>
  customer?: { customer_id?: string; id?: string; email?: string; name?: string } | null
  product?: { id?: string } | null
}

type InvoicePayload = {
  invoice_id?: string
  period_end?: string
  metadata?: Record<string, unknown>
  customer?: { customer_id?: string; email?: string } | null
  subscription?: { subscription_id?: string } | null
}

type WebhookEvent = {
  id?: string
  type?: string
  created_at?: string
  data?: SubscriptionPayload & InvoicePayload & { checkout_id?: string }
}

function appUrl(path: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL?.trim()
  if (!base) return undefined
  let url: URL
  try {
    url = new URL(path, base.endsWith("/") ? base : `${base}/`)
  } catch {
    return undefined
  }
  const host = url.hostname.replace(/^\[|\]$/g, "")
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0" || host.endsWith(".local")
  const privateNet = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)
  if (local || privateNet || (url.protocol !== "https:" && url.protocol !== "http:")) return undefined
  return url.toString()
}

function config() {
  const apiKey = process.env.BACHS_API_KEY?.trim()
  const webhookSecret = process.env.BACHS_WEBHOOK_SECRET?.trim()
  const products: Record<PaidPlanId, string | undefined> = {
    starter: process.env.BACHS_STARTER_PRODUCT_ID?.trim() || undefined,
    builder: process.env.BACHS_BUILDER_PRODUCT_ID?.trim() || undefined,
    pro: process.env.BACHS_PRO_PRODUCT_ID?.trim() || undefined,
  }
  const starterPackProductId = process.env.BACHS_STARTER_PACK_PRODUCT_ID?.trim() || undefined
  if (!apiKey || !products.pro) throw new BillingError("Payments aren't set up on this server yet.", 503)
  const configured = process.env.BACHS_API_URL?.trim().replace(/\/$/, "")
  const baseUrl = configured || (apiKey.startsWith("sk_live_") ? "https://api.bachs.io" : "https://sandbox-api.bachs.io")
  if (!apiKey.startsWith("sk_live_") && !apiKey.startsWith("sk_sandbox_") && !configured) {
    throw new BillingError("Payments aren't set up on this server yet.", 503)
  }
  return { apiKey, webhookSecret, products, starterPackProductId, baseUrl }
}

function isStarterPackMetadata(metadata: Record<string, unknown> | undefined | null) {
  return asString(metadata?.pack) === STARTER_PACK_ID
}

function productIdForPlan(plan: PaidPlanId) {
  const productId = config().products[plan]
  if (!productId) {
    throw new BillingError(`${PLANS[plan].name} checkout isn't set up on this server yet.`, 503)
  }
  return productId
}

function planFromProductId(productId: string | undefined | null): PaidPlanId | null {
  if (!productId) return null
  const { products } = config()
  for (const plan of Object.keys(products) as PaidPlanId[]) {
    if (products[plan] === productId) return plan
  }
  return null
}

/** HMAC-SHA256 of `{timestamp}.{rawBody}`, matching `X-Bachs-Signature-V2`. */
export function verifyBachsSignature(header: string | null, rawBody: string, secret: string, toleranceSeconds = 300) {
  if (!header || !secret) return false
  const parts = header.split(",").map((part) => {
    const index = part.indexOf("=")
    return index === -1 ? ["", ""] : [part.slice(0, index).trim(), part.slice(index + 1).trim()]
  })
  const timestamp = Number(parts.find(([key]) => key === "t")?.[1])
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) return false
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")
  return parts.some(([key, signature]) => {
    const given = signature.toLowerCase()
    if (key !== "v1" || given.length !== expected.length) return false
    return timingSafeEqual(Buffer.from(given), Buffer.from(expected))
  })
}

function asString(value: unknown) {
  return typeof value === "string" ? value : ""
}

function decimalToMinor(amount: string | undefined) {
  if (!amount || !/^\d+(\.\d+)?$/.test(amount)) return 0
  const [whole, fraction = ""] = amount.split(".")
  const minor = Number(whole) * 100 + Number((fraction + "00").slice(0, 2))
  return Number.isSafeInteger(minor) ? minor : 0
}

function parseDate(value: string | null | undefined) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

async function bachsFetch<T>(path: string, init?: { method?: string; body?: string; idempotencyKey?: string }): Promise<T> {
  const { apiKey, baseUrl } = config()
  let response: Response
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: init?.method ?? "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
      },
      body: init?.body,
      signal: AbortSignal.timeout(30_000),
    })
  } catch (cause) {
    console.error("Bachs request failed", path, cause)
    throw new BillingError("We couldn't reach our payment provider. Please try again.", 502)
  }
  const payload = (await response.json().catch(() => null)) as (T & { error_code?: string }) | null
  if (!response.ok || !payload) {
    console.error("Bachs request failed", path, response.status, payload?.error_code)
    const status = response.status === 404 ? 404 : 502
    throw new BillingError(
      status === 404 ? "The checkout could not be found." : "We couldn't reach our payment provider. Please try again.",
      status
    )
  }
  return payload
}

async function loadUser(userId: number) {
  const [user] = await db.select().from(users).where(eq(users.id, userId))
  return user
}

function customerIdOf(customer: SubscriptionPayload["customer"]) {
  return customer?.customer_id || customer?.id || ""
}

function subscriptionFrom(payload: SubscriptionPayload) {
  return {
    subscriptionId: payload.subscription_id || payload.id || "",
    customerId: customerIdOf(payload.customer),
    email: payload.customer?.email || "",
    productId: payload.product_id || payload.product?.id || "",
    status: payload.status || "",
    currentPeriodEnd: payload.current_period_end ?? null,
    cancelAtPeriodEnd: payload.cancel_at_period_end === true,
    metadata: payload.metadata ?? {},
    amount: payload.amount,
    currency: payload.currency,
  }
}

async function findUser(hints: { userId?: string; customerId?: string; subscriptionId?: string; email?: string }) {
  if (hints.userId && /^\d+$/.test(hints.userId)) {
    const user = await loadUser(Number(hints.userId))
    if (user) return user
  }
  if (hints.subscriptionId) {
    const [user] = await db.select().from(users).where(eq(users.stripeSubscriptionId, hints.subscriptionId))
    if (user) return user
  }
  if (hints.customerId) {
    const [user] = await db.select().from(users).where(eq(users.stripeCustomerId, hints.customerId))
    if (user) return user
  }
  if (hints.email) {
    const [user] = await db.select().from(users).where(eq(users.email, hints.email))
    if (user) return user
  }
  return null
}

/** Saves the subscription Bachs sent. A repeated or older event changes nothing. */
async function applySubscription(payload: SubscriptionPayload, eventAt: Date) {
  const state = subscriptionFrom(payload)
  if (!state.subscriptionId) return
  const planFromProduct = planFromProductId(state.productId)
  const planFromMeta = isPaidPlanId(asString(state.metadata.plan)) ? (asString(state.metadata.plan) as PaidPlanId) : null
  const paidPlan = planFromProduct ?? planFromMeta
  if (state.productId && !paidPlan) {
    console.error("Bachs subscription is for an unknown product", state.subscriptionId, state.productId)
    return
  }
  const user = await findUser({
    userId: asString(state.metadata.user_id),
    customerId: state.customerId,
    subscriptionId: state.subscriptionId,
    email: state.email,
  })
  if (!user) {
    console.error("Bachs subscription has no user", state.subscriptionId)
    return
  }

  const keepsAccess = ACCESS_STATUSES.has(state.status)
  const periodEnd = parseDate(state.currentPeriodEnd)
  await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(users).where(eq(users.id, user.id)).for("update")
    if (!locked) return
    if (locked.billingSyncedAt && locked.billingSyncedAt > eventAt) return
    const differentSubscription =
      locked.stripeSubscriptionId?.startsWith("sub_") && locked.stripeSubscriptionId !== state.subscriptionId
    if (differentSubscription) {
      // A second checkout must not drop a paid plan, or replace a period that already runs longer.
      if (!keepsAccess) return
      const currentEnd = locked.currentPeriodEnd?.getTime() ?? 0
      const nextEnd = periodEnd?.getTime() ?? 0
      if (nextEnd <= currentEnd) return
    }

    if (keepsAccess) {
      const nextPlan: PlanId = paidPlan ?? (isPaidPlan(locked.plan) ? locked.plan : "pro")
      await tx
        .update(users)
        .set({
          plan: nextPlan,
          currentPeriodEnd: periodEnd ?? locked.currentPeriodEnd,
          cancelAtPeriodEnd: state.cancelAtPeriodEnd,
          stripeCustomerId: state.customerId || locked.stripeCustomerId,
          stripeSubscriptionId: state.subscriptionId,
          billingSyncedAt: eventAt,
        })
        .where(eq(users.id, locked.id))
      return
    }

    const removed = locked.monthlyCredits
    await tx
      .update(users)
      .set({
        plan: "free",
        monthlyCredits: 0,
        stripeSubscriptionId: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        stripeCustomerId: state.customerId || locked.stripeCustomerId,
        billingSyncedAt: eventAt,
      })
      .where(eq(users.id, locked.id))
    if (removed === 0) return
    await tx
      .insert(creditTransactions)
      .values({
        userId: locked.id,
        amount: -removed,
        balanceAfter: locked.credits,
        reason: "plan-ended",
        reference: `bachs:ended:${state.subscriptionId}`,
      })
      .onConflictDoNothing()
  })

  const checkoutId = asString(state.metadata.checkout_id)
  if (keepsAccess && checkoutId) {
    await db
      .update(billingPayments)
      .set({
        status: "success",
        orderNo: state.subscriptionId,
        paidAt: eventAt,
        ...(state.amount ? { amount: decimalToMinor(state.amount) } : {}),
        ...(state.currency ? { currency: state.currency.toUpperCase() } : {}),
      })
      .where(eq(billingPayments.reference, checkoutId))
  }
}

async function applyInvoicePaid(invoice: InvoicePayload) {
  const invoiceId = invoice.invoice_id
  if (!invoiceId) return
  const subscriptionId = invoice.subscription?.subscription_id || ""
  let payload: SubscriptionPayload | null = null
  if (subscriptionId) {
    payload = await bachsFetch<SubscriptionPayload>(`/v1/subscriptions/${subscriptionId}`)
  }
  const state = payload ? subscriptionFrom(payload) : null
  const user = await findUser({
    userId: asString(invoice.metadata?.user_id) || asString(state?.metadata.user_id),
    customerId: invoice.customer?.customer_id || state?.customerId,
    subscriptionId,
    email: invoice.customer?.email || state?.email,
  })
  if (!user) {
    console.error("Bachs invoice has no user", invoiceId)
    return
  }
  const invoicePlan = planFromProductId(state?.productId) ?? (isPaidPlan(user.plan) ? user.plan : null)
  if (state?.productId && !planFromProductId(state.productId)) {
    console.error("Bachs invoice is for an unknown product", invoiceId)
    return
  }
  if (payload) await applySubscription(payload, new Date())
  if (invoicePlan) await grantPlanCredits(user.id, invoicePlan, `bachs:${invoiceId}`)
}

async function portalUrl(customerId: string) {
  const session = await bachsFetch<{ url?: string }>(`/v1/customers/${customerId}/portal-sessions`, {
    method: "POST",
    idempotencyKey: `portal-${customerId}-${Date.now().toString(36)}`,
  })
  if (!session.url) throw new BillingError("We couldn't open billing. Please try again.", 502)
  return session.url
}

async function recordPendingCheckout(userId: number, checkout: CheckoutSession) {
  if (!checkout.checkout_url || !checkout.checkout_id) {
    console.error("Bachs checkout was not created")
    throw new BillingError("We couldn't open the checkout. Please try again.", 502)
  }
  const slug = new URL(checkout.checkout_url).pathname.split("/").filter(Boolean).pop() || ""
  await db
    .insert(billingPayments)
    .values({
      userId,
      reference: checkout.checkout_id,
      orderNo: slug && slug !== checkout.checkout_id ? slug : null,
      amount: decimalToMinor(checkout.amount),
      currency: (checkout.currency || "NGN").toUpperCase(),
      status: "pending",
    })
    .onConflictDoNothing()
  return checkout.checkout_url
}

function checkoutCustomer(user: { stripeCustomerId: string | null; email: string; name: string | null }) {
  const name = user.name?.trim()
  return user.stripeCustomerId?.startsWith("cust_")
    ? { customer_id: user.stripeCustomerId }
    : { email: user.email, ...(name ? { name } : {}) }
}

/** Where to send someone to subscribe, or to the portal when they already do. */
export async function createCheckoutUrl(userId: number, plan: PaidPlanId = "pro") {
  const user = await loadUser(userId)
  if (!user) throw new BillingError("Please sign in to continue.", 401)
  if (isPaidPlan(user.plan) && user.stripeCustomerId?.startsWith("cust_") && user.stripeSubscriptionId?.startsWith("sub_")) {
    return portalUrl(user.stripeCustomerId)
  }
  const productId = productIdForPlan(plan)
  const reference = `${plan}_${user.id}_${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`
  const successUrl = appUrl("/pricing")
  const cancelUrl = appUrl("/pricing?checkout=cancel")
  const checkout = await bachsFetch<CheckoutSession>("/v1/checkout-sessions", {
    method: "POST",
    idempotencyKey: reference,
    body: JSON.stringify({
      product_cart: [{ product_id: productId, quantity: 1 }],
      customer: checkoutCustomer(user),
      billing_currency: "NGN",
      metadata: { user_id: String(user.id), plan },
      reference,
      ...(successUrl ? { success_url: successUrl } : {}),
      ...(cancelUrl ? { cancel_url: cancelUrl } : {}),
    }),
  })
  return recordPendingCheckout(user.id, checkout)
}

/**
 * One-time Starter launch pack: ₦3,999 for 90 days of Starter, no subscription.
 * Uses BACHS_STARTER_PACK_PRODUCT_ID when set; otherwise a raw NGN amount.
 */
export async function createStarterPackCheckoutUrl(userId: number) {
  const user = await loadUser(userId)
  if (!user) throw new BillingError("Please sign in to continue.", 401)
  if (isPaidPlan(user.plan) && user.stripeSubscriptionId?.startsWith("sub_") && user.stripeCustomerId?.startsWith("cust_")) {
    return portalUrl(user.stripeCustomerId)
  }
  const { starterPackProductId } = config()
  const reference = `pack_${STARTER_PACK_ID}_${user.id}_${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`
  const successUrl = appUrl("/pricing")
  const cancelUrl = appUrl("/pricing?checkout=cancel")
  const amount = `${STARTER_PACK_PRICE_NGN}.00`
  const pricingSource = starterPackProductId
    ? { product_cart: [{ product_id: starterPackProductId, quantity: 1 }] }
    : { pricing: { currency: "NGN", amount } }
  const checkout = await bachsFetch<CheckoutSession>("/v1/checkout-sessions", {
    method: "POST",
    idempotencyKey: reference,
    body: JSON.stringify({
      ...pricingSource,
      customer: checkoutCustomer(user),
      customer_creation: "always",
      billing_currency: "NGN",
      metadata: { user_id: String(user.id), plan: "starter", pack: STARTER_PACK_ID },
      reference,
      ...(successUrl ? { success_url: successUrl } : {}),
      ...(cancelUrl ? { cancel_url: cancelUrl } : {}),
    }),
  })
  return recordPendingCheckout(user.id, checkout)
}

/**
 * Grants Starter until now+90 days (or extends an active Starter period).
 * Idempotent per checkout id. No Bachs subscription is created.
 */
async function applyStarterPack(userId: number, checkoutId: string, eventAt: Date, customerId?: string | null) {
  const periodMs = STARTER_PACK_DAYS * 24 * 60 * 60 * 1000
  const marked = await db
    .update(billingPayments)
    .set({
      status: "success",
      orderNo: `pack:${checkoutId}`,
      paidAt: eventAt,
      amount: STARTER_PACK_PRICE_NGN * 100,
      currency: "NGN",
    })
    .where(and(eq(billingPayments.reference, checkoutId), ne(billingPayments.status, "success")))
    .returning({ id: billingPayments.id })

  const alreadyFulfilled = marked.length === 0

  await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(users).where(eq(users.id, userId)).for("update")
    if (!locked) return
    if (locked.billingSyncedAt && locked.billingSyncedAt > eventAt) return
    // Don't shorten or replace an active Bachs subscription.
    if (locked.stripeSubscriptionId?.startsWith("sub_") && locked.plan !== "free") return
    // Idempotent retry: period already set for this pack.
    if (alreadyFulfilled && locked.plan === "starter" && locked.currentPeriodEnd) return

    const base =
      !alreadyFulfilled &&
      locked.plan === "starter" &&
      locked.currentPeriodEnd &&
      locked.currentPeriodEnd.getTime() > eventAt.getTime()
        ? locked.currentPeriodEnd
        : eventAt
    const periodEnd = new Date(base.getTime() + periodMs)
    await tx
      .update(users)
      .set({
        plan: "starter",
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
        stripeSubscriptionId: null,
        stripeCustomerId: customerId?.startsWith("cust_") ? customerId : locked.stripeCustomerId,
        billingSyncedAt: eventAt,
      })
      .where(eq(users.id, locked.id))
  })

  await grantPlanCredits(userId, "starter", `bachs:pack:${checkoutId}`)
}

/** Opens the customer portal when Bachs already knows this person, otherwise starts checkout. */
export async function manageBillingUrl(userId: number) {
  const user = await loadUser(userId)
  if (!user) throw new BillingError("Please sign in to continue.", 401)
  if (user.stripeCustomerId?.startsWith("cust_")) return portalUrl(user.stripeCustomerId)
  return createCheckoutUrl(userId, "starter")
}

async function readCheckout(id: string) {
  try {
    return await bachsFetch<CheckoutSession>(`/v1/checkout-sessions/${encodeURIComponent(id)}`)
  } catch (cause) {
    if (cause instanceof BillingError && cause.status === 404) return null
    throw cause
  }
}

/** Reads the checkout from Bachs and applies it. Safe to call more than once. The redirect alone is not trusted. */
export async function confirmCheckout(userId: number, checkoutId: string) {
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(checkoutId)) return { status: "unknown" as const }
  let session = await readCheckout(checkoutId)
  let reference = checkoutId
  if (!session || asString(session.metadata?.user_id) !== String(userId)) {
    const [matched] = await db
      .select()
      .from(billingPayments)
      .where(and(eq(billingPayments.userId, userId), or(eq(billingPayments.reference, checkoutId), eq(billingPayments.orderNo, checkoutId))))
      .limit(1)
    const [latest] = matched
      ? [matched]
      : await db
          .select()
          .from(billingPayments)
          .where(eq(billingPayments.userId, userId))
          .orderBy(desc(billingPayments.createdAt))
          .limit(1)
    const recent = latest?.createdAt && Date.now() - latest.createdAt.getTime() < 24 * 60 * 60 * 1000
    if (!matched && !recent) return { status: "unknown" as const }
    if (!latest?.reference.startsWith("chk_")) return { status: "unknown" as const }
    session = await readCheckout(latest.reference)
    reference = latest.reference
    if (!session || asString(session.metadata?.user_id) !== String(userId)) return { status: "unknown" as const }
  }

  const terminal = session.status === "expired" || session.status === "cancelled" || session.payment_status === "canceled"
  if (terminal) {
    await db
      .update(billingPayments)
      .set({ status: "failed" })
      .where(and(eq(billingPayments.reference, reference), ne(billingPayments.status, "success")))
    return { status: "failed" as const }
  }

  const paid = session.status === "completed" || session.payment_status === "succeeded"
  if (!paid) return { status: "pending" as const }

  const subscriptionId = session.charge?.subscription_id || session.charge?.invoice?.subscription_id
  if (isStarterPackMetadata(session.metadata) && !subscriptionId) {
    const customerId = session.customer?.customer_id || session.customer?.id || null
    await applyStarterPack(userId, reference, new Date(), customerId)
    const [user] = await db.select({ plan: users.plan }).from(users).where(eq(users.id, userId))
    if (!user || !isPaidPlan(user.plan)) return { status: "pending" as const }
    return { status: "success" as const }
  }

  if (subscriptionId) {
    const subscription = await bachsFetch<SubscriptionPayload>(`/v1/subscriptions/${subscriptionId}`)
    await applySubscription(subscription, new Date())
  }
  const [user] = await db.select({ plan: users.plan }).from(users).where(eq(users.id, userId))
  if (!user || !isPaidPlan(user.plan)) return { status: "pending" as const }
  if (subscriptionId) {
    await db
      .update(billingPayments)
      .set({ status: "success", orderNo: subscriptionId, paidAt: new Date() })
      .where(eq(billingPayments.reference, reference))
  }
  const invoiceId = session.charge?.invoice?.invoice_id
  if (invoiceId) await grantPlanCredits(userId, user.plan, `bachs:${invoiceId}`)
  return { status: "success" as const }
}

/**
 * Checks that a delivery really is from Bachs, then updates the subscription or the month's credits.
 * A 5xx answer makes Bachs send the event again. A bad signature is not retried.
 */
export async function handleBachsWebhook(raw: string, headers: Headers) {
  const { webhookSecret } = config()
  if (!webhookSecret) throw new BillingError("Payments aren't set up on this server yet.", 503)
  const signature = headers.get("x-bachs-signature-v2")
  if (!verifyBachsSignature(signature, raw, webhookSecret)) throw new BillingError("Bad signature.", 400)

  let event: WebhookEvent
  try {
    event = JSON.parse(raw) as WebhookEvent
  } catch {
    throw new BillingError("Invalid callback.", 400)
  }
  const eventAt = parseDate(event.created_at) ?? new Date()
  const data = event.data
  if (!data) return

  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await applySubscription(data, eventAt)
      return
    case "invoice.paid":
      await applyInvoicePaid(data)
      return
    case "invoice.payment_failed":
      console.error("Bachs renewal payment failed", data.invoice_id, data.subscription?.subscription_id)
      return
    case "checkout.completed":
    case "collection.succeeded": {
      const checkoutId = asString(data.checkout_id)
      if (!checkoutId) return
      const session = await readCheckout(checkoutId)
      if (!session) return
      const subscriptionId = session.charge?.subscription_id || session.charge?.invoice?.subscription_id
      const userId = Number(asString(session.metadata?.user_id))
      if (isStarterPackMetadata(session.metadata) && !subscriptionId && Number.isInteger(userId) && userId > 0) {
        const customerId = session.customer?.customer_id || session.customer?.id || null
        await applyStarterPack(userId, checkoutId, eventAt, customerId)
        return
      }
      if (subscriptionId) {
        const subscription = await bachsFetch<SubscriptionPayload>(`/v1/subscriptions/${subscriptionId}`)
        await applySubscription(subscription, eventAt)
      }
      const invoiceId = session.charge?.invoice?.invoice_id
      const metaPlan = asString(session.metadata?.plan)
      if (invoiceId && Number.isInteger(userId) && userId > 0) {
        const [row] = await db.select({ plan: users.plan }).from(users).where(eq(users.id, userId))
        const plan = (isPaidPlanId(metaPlan) ? metaPlan : null) ?? (row && isPaidPlan(row.plan) ? row.plan : null)
        if (plan) await grantPlanCredits(userId, plan, `bachs:${invoiceId}`)
      }
      if (checkoutId && subscriptionId) {
        await db
          .update(billingPayments)
          .set({ status: "success", orderNo: subscriptionId, paidAt: eventAt })
          .where(eq(billingPayments.reference, checkoutId))
      }
      return
    }
    case "checkout.expired":
      if (data.checkout_id) {
        await db
          .update(billingPayments)
          .set({ status: "failed" })
          .where(and(eq(billingPayments.reference, data.checkout_id), ne(billingPayments.status, "success")))
      }
      return
    default:
      return
  }
}

/**
 * Schedules a paid plan to end with Bachs when the paid period is over, or takes that back.
 * Undoing a scheduled cancellation is done in the customer portal. Bachs has no resume call.
 */
export async function setDowngrade(userId: number, cancelAtPeriodEnd: boolean) {
  const user = await loadUser(userId)
  if (!user) throw new BillingError("Please sign in to continue.", 401)
  if (!isPaidPlan(user.plan)) throw new BillingError("You're already on Free.", 409)

  if (user.stripeSubscriptionId?.startsWith("sub_")) {
    if (!cancelAtPeriodEnd) {
      if (!user.stripeCustomerId?.startsWith("cust_")) {
        throw new BillingError("We couldn't open billing. Please try again.", 502)
      }
      return { url: await portalUrl(user.stripeCustomerId) }
    }
    const subscription = await bachsFetch<SubscriptionPayload>(`/v1/subscriptions/${user.stripeSubscriptionId}`, {
      method: "DELETE",
      body: JSON.stringify({ cancel_at_period_end: true, reason: "Customer requested" }),
    })
    await applySubscription(subscription, new Date())
    return {}
  }

  if (user.currentPeriodEnd && user.currentPeriodEnd.getTime() <= Date.now()) {
    await endProPlan(user.id, `ended:period:${user.currentPeriodEnd.toISOString()}`)
    return {}
  }
  await db.update(users).set({ cancelAtPeriodEnd }).where(eq(users.id, user.id))
  return {}
}
