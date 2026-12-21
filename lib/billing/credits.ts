import { randomUUID } from "node:crypto"
import { NextResponse } from "next/server"
import { and, count, eq, gte, lt, sql } from "drizzle-orm"

import { builderCalls, builds, creditTransactions, db, projects, screens, users, type Project } from "@/db"
import type { AppPlan } from "@/lib/agent-protocol"
import { readBuilderRoute } from "@/lib/agent/provider-settings"
import {
  EDIT_CREDITS,
  FREE_DAILY_CREDITS,
  FREE_DAILY_MONTHLY_CAP,
  IMAGE_CREDITS,
  PLAN_TURN_CREDITS,
  PLANS,
  SCREEN_CREDITS,
  buildCost,
  isPaidPlan,
  suggestedUpgradePlan,
  utcWeekKey,
  weeklyCreditsFor,
  type CreditReason,
  type PaidPlanId,
  type PlanId,
  type UpgradeReason,
} from "@/lib/plans"
import { creditsFromModelUsage } from "@/lib/token-cost"

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** A plan limit stopped this, and the browser shows an upgrade prompt for `reason`. */
export class PlanLimitError extends Error {
  constructor(
    readonly reason: UpgradeReason,
    message: string,
    readonly status = 403
  ) {
    super(message)
  }
}

export function planLimitResponse(error: PlanLimitError) {
  return NextResponse.json({ error: error.message, code: error.reason }, { status: error.status })
}

function notEnoughCredits(needed: number) {
  return new PlanLimitError("credits", `This needs ${needed} credits, and you don't have enough left.`, 402)
}

function projectLimitReached(maxProjects: number) {
  const next = PLANS[suggestedUpgradePlan("free")].name
  return new PlanLimitError(
    "projects",
    `The Free plan includes ${maxProjects} projects. Upgrade to ${next} for more projects, or delete one to make room.`
  )
}

export function screenLimitMessage(plan: PlanId) {
  return `The ${PLANS[plan].name} plan allows ${PLANS[plan].maxScreens} screens per project.`
}

/** Stops a chat with the agent, or a new project, that no change could come out of. */
export function assertCanUseAgent(credits: number) {
  if (credits < PLAN_TURN_CREDITS) throw notEnoughCredits(PLAN_TURN_CREDITS)
}

/** Takes `amount`, this month's credits first, or throws without taking any. */
export async function spendCredits(
  userId: number,
  amount: number,
  entry: { reason: CreditReason; projectId?: string | null; reference: string }
) {
  if (amount <= 0) return
  await db.transaction(async (tx) => {
    // The row is checked and changed in one statement, so spending at once from two tabs can't go below zero.
    const [user] = await tx
      .update(users)
      .set({
        monthlyCredits: sql`${users.monthlyCredits} - least(${users.monthlyCredits}, ${amount}::int)`,
        credits: sql`${users.credits} - greatest(${amount}::int - ${users.monthlyCredits}, 0)`,
      })
      .where(and(eq(users.id, userId), sql`${users.credits} + ${users.monthlyCredits} >= ${amount}::int`))
      .returning({ credits: users.credits, monthlyCredits: users.monthlyCredits })
    if (!user) throw notEnoughCredits(amount)
    await tx.insert(creditTransactions).values({
      reason: entry.reason,
      projectId: entry.projectId ?? null,
      reference: entry.reference,
      userId,
      amount: -amount,
      balanceAfter: user.credits + user.monthlyCredits,
    })
  })
}

/**
 * Spends up to `amount` of what they have left. Used when settling a build that
 * already reserved a floor — we take the rest if they can pay, without failing the build.
 * Returns how much was taken.
 */
export async function spendCreditsAvailable(
  userId: number,
  amount: number,
  entry: { reason: CreditReason; projectId?: string | null; reference: string }
) {
  if (amount <= 0) return 0
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update")
    const available = user.credits + user.monthlyCredits
    const take = Math.min(amount, available)
    if (take <= 0) return 0
    const saved = await tx
      .insert(creditTransactions)
      .values({
        reason: entry.reason,
        projectId: entry.projectId ?? null,
        reference: entry.reference,
        userId,
        amount: -take,
        balanceAfter: available - take,
      })
      .onConflictDoNothing()
      .returning({ id: creditTransactions.id })
    if (saved.length === 0) return 0
    const fromMonthly = Math.min(user.monthlyCredits, take)
    await tx
      .update(users)
      .set({
        monthlyCredits: user.monthlyCredits - fromMonthly,
        credits: user.credits - (take - fromMonthly),
      })
      .where(eq(users.id, userId))
    return take
  })
}

/**
 * Gives credits back once per `reference`, as credits that don't expire, since
 * the month they came from may be over by now. Returns whether it did.
 */
export async function refundCredits(userId: number, amount: number, entry: { projectId?: string | null; reference: string }) {
  if (amount <= 0) return false
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update")
    const saved = await tx
      .insert(creditTransactions)
      .values({
        projectId: entry.projectId ?? null,
        reference: entry.reference,
        userId,
        amount,
        balanceAfter: user.credits + user.monthlyCredits + amount,
        reason: "refund",
      })
      .onConflictDoNothing()
      .returning({ id: creditTransactions.id })
    if (saved.length === 0) return false
    await tx.update(users).set({ credits: user.credits + amount }).where(eq(users.id, userId))
    return true
  })
}

export type BuildCharge = { id: string; credits: number }

/** Charges the prepaid floor for a build of `plan`, before anything about the build is saved. */
export async function chargeForBuild(project: Pick<Project, "id" | "userId">, plan: AppPlan, userPlan: PlanId): Promise<BuildCharge> {
  const rows = await db.select({ slug: screens.slug, code: screens.code }).from(screens).where(eq(screens.projectId, project.id))
  // Someone who has downgraded keeps a bigger app they've built, but can't build more of it.
  const hasUnbuilt = plan.screens.some((screen) => !rows.some((row) => row.slug === screen.id && row.code))
  if (hasUnbuilt && plan.screens.length > PLANS[userPlan].maxScreens) {
    throw new PlanLimitError(
      "screens",
      `${screenLimitMessage(userPlan)} Upgrade to ${PLANS[suggestedUpgradePlan(userPlan)].name} to build this one, or remove some screens.`
    )
  }

  const id = randomUUID()
  const credits = buildCost(plan, rows)
  if (credits > 0) {
    await spendCredits(project.userId, credits, {
      reason: plan.pendingChanges ? "edit" : "build",
      projectId: project.id,
      reference: `build:${id}`,
    })
  }
  return { id, credits }
}

/** Charges the prepaid floor for rebuilding one screen that failed and has no code yet. */
export async function chargeForScreenRetry(project: Pick<Project, "id" | "userId">, screen: { code: string | null }): Promise<BuildCharge> {
  const id = randomUUID()
  const credits = screen.code ? 0 : SCREEN_CREDITS
  if (credits > 0) {
    await spendCredits(project.userId, credits, {
      reason: "build",
      projectId: project.id,
      reference: `build:${id}`,
    })
  }
  return { id, credits }
}

function imageChargeBase(projectId: string, key: string) {
  return `image:${projectId}:${key}`
}

function isUniqueViolation(cause: unknown) {
  const code = (cause as { code?: string; cause?: { code?: string } } | null)?.code
    ?? (cause as { cause?: { code?: string } } | null)?.cause?.code
  return code === "23505"
}

/**
 * Charges one credit for a generated picture. A retry of the same object does not charge again,
 * unless the earlier charge was refunded after a failure. Returns false when they cannot pay.
 */
export async function chargeForGeneratedImage(userId: number, projectId: string, key: string) {
  const base = imageChargeBase(projectId, key)
  for (let attempt = 1; attempt <= 12; attempt++) {
    const reference = attempt === 1 ? base : `${base}:${attempt}`
    const [spend] = await db
      .select({ id: creditTransactions.id })
      .from(creditTransactions)
      .where(eq(creditTransactions.reference, reference))
    const [refund] = await db
      .select({ id: creditTransactions.id })
      .from(creditTransactions)
      .where(eq(creditTransactions.reference, `refund:${reference}`))
    if (spend && !refund) return true
    if (spend && refund) continue
    try {
      await spendCredits(userId, IMAGE_CREDITS, { reason: "image", projectId, reference })
      return true
    } catch (cause) {
      if (cause instanceof PlanLimitError) return false
      if (isUniqueViolation(cause)) return true
      throw cause
    }
  }
  return false
}

/** Gives back the credit for a picture that was charged and then could not be delivered. */
export async function refundGeneratedImage(userId: number, projectId: string, key: string) {
  const base = imageChargeBase(projectId, key)
  for (let attempt = 12; attempt >= 1; attempt--) {
    const reference = attempt === 1 ? base : `${base}:${attempt}`
    const [spend] = await db
      .select({ id: creditTransactions.id })
      .from(creditTransactions)
      .where(eq(creditTransactions.reference, reference))
    const [refund] = await db
      .select({ id: creditTransactions.id })
      .from(creditTransactions)
      .where(eq(creditTransactions.reference, `refund:${reference}`))
    if (spend && !refund) {
      await refundCredits(userId, IMAGE_CREDITS, { projectId, reference: `refund:${reference}` })
      return
    }
  }
}

/** Charges one Plan/Build mode planner turn. Chat mode stays free. */
export async function chargeForPlanTurn(project: Pick<Project, "id" | "userId">): Promise<{ id: string; credits: number }> {
  const id = randomUUID()
  await spendCredits(project.userId, PLAN_TURN_CREDITS, {
    reason: "plan",
    projectId: project.id,
    reference: `plan:${id}`,
  })
  return { id, credits: PLAN_TURN_CREDITS }
}

/** Gives back a charge whose build never started. */
export function refundCharge(project: Pick<Project, "id" | "userId">, charge: BuildCharge) {
  return refundCredits(project.userId, charge.credits, { projectId: project.id, reference: `refund:${charge.id}` })
}

async function tokenCreditsForBuild(buildId: string) {
  const rows = await db
    .select({
      model: builderCalls.model,
      inputTokens: sql<number>`coalesce(sum(${builderCalls.inputTokens}), 0)::int`,
      outputTokens: sql<number>`coalesce(sum(${builderCalls.outputTokens}), 0)::int`,
      calls: sql<number>`count(*)::int`,
    })
    .from(builderCalls)
    .where(eq(builderCalls.buildId, buildId))
    .groupBy(builderCalls.model)
  const callCount = rows.reduce((sum, row) => sum + row.calls, 0)
  if (callCount === 0) return { credits: 0, metered: true as const }
  const route = await readBuilderRoute()
  const credits = creditsFromModelUsage(
    rows.map((row) => ({ model: row.model, inputTokens: row.inputTokens, outputTokens: row.outputTokens })),
    route.modelPrices,
    { input: route.inputPricePerMillion, output: route.outputPricePerMillion }
  )
  // If admin token prices are unset, credits come back 0 even with heavy usage —
  // keep the prepaid reserve instead of refunding as if nothing ran.
  if (credits === 0) return { credits: 0, metered: false as const }
  return { credits, metered: true as const }
}

/**
 * Settles a build to actual token usage (with a floor for finished screens).
 * Refunds unused reserve or charges the overage when tokens cost more.
 * Safe to call twice. Returns how many credits were finally kept for the build.
 */
export async function settleBuildCredits(buildId: string): Promise<{ reserved: number; used: number; refunded: number; chargedExtra: number }> {
  const [build] = await db
    .select({ charged: builds.creditsCharged, startedAt: builds.createdAt, project: projects })
    .from(builds)
    .innerJoin(projects, eq(projects.id, builds.projectId))
    .where(eq(builds.id, buildId))
  if (!build) return { reserved: 0, used: 0, refunded: 0, chargedExtra: 0 }

  const reserved = build.charged
  const rows = await db
    .select({ code: screens.code, status: screens.status, updatedAt: screens.updatedAt })
    .from(screens)
    .where(eq(screens.projectId, build.project.id))
  // Only screens this build queued. A retry of one screen must not price the others.
  const attempted = rows.filter((row) => row.updatedAt >= build.startedAt)
  const finished = attempted.filter((row) => row.status === "done" && row.code).length
  const floor = finished * SCREEN_CREDITS + (build.project.plan?.pendingChanges && finished > 0 ? EDIT_CREDITS : 0)
  const { credits: fromTokens, metered } = await tokenCreditsForBuild(buildId)
  // Unmetered (no prices) keeps at least the reserve so we don't undercharge.
  const used = metered ? Math.max(fromTokens, floor) : Math.max(reserved, floor)

  let refunded = 0
  let chargedExtra = 0

  if (used < reserved) {
    const amount = reserved - used
    const ok = await refundCredits(build.project.userId, amount, {
      projectId: build.project.id,
      reference: `settle-refund:${buildId}`,
    })
    if (ok) refunded = amount
  } else if (used > reserved) {
    chargedExtra = await spendCreditsAvailable(build.project.userId, used - reserved, {
      reason: "settle",
      projectId: build.project.id,
      reference: `settle:${buildId}`,
    })
  }

  const finalCharged = reserved - refunded + chargedExtra
  if (finalCharged !== reserved) {
    await db.update(builds).set({ creditsCharged: finalCharged }).where(eq(builds.id, buildId))
  }

  return { reserved, used: finalCharged, refunded, chargedExtra }
}

/**
 * @deprecated Prefer settleBuildCredits — kept as a thin alias for older call sites.
 * Gives back what a failed build was charged for and didn't finish.
 */
export async function refundUnfinishedBuild(buildId: string) {
  const result = await settleBuildCredits(buildId)
  return result.refunded
}

/**
 * Free plan only: grant today's drip into permanent credits once per UTC day,
 * capped per calendar month. Idempotent via `daily:{userId}:{YYYY-MM-DD}`.
 */
export async function ensureDailyCredits(userId: number, plan: PlanId) {
  if (plan !== "free") return 0
  const now = new Date()
  const day = now.toISOString().slice(0, 10)
  const monthStart = `${day.slice(0, 7)}-01`
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  const monthEnd = nextMonth.toISOString().slice(0, 10)

  const [monthRow] = await db
    .select({ granted: sql<number>`coalesce(sum(${creditTransactions.amount}), 0)::int` })
    .from(creditTransactions)
    .where(
      and(
        eq(creditTransactions.userId, userId),
        eq(creditTransactions.reason, "daily"),
        gte(creditTransactions.createdAt, new Date(`${monthStart}T00:00:00.000Z`)),
        lt(creditTransactions.createdAt, new Date(`${monthEnd}T00:00:00.000Z`))
      )
    )
  const already = monthRow?.granted ?? 0
  if (already >= FREE_DAILY_MONTHLY_CAP) return 0
  const amount = Math.min(FREE_DAILY_CREDITS, FREE_DAILY_MONTHLY_CAP - already)
  if (amount <= 0) return 0

  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update")
    const saved = await tx
      .insert(creditTransactions)
      .values({
        userId,
        amount,
        balanceAfter: user.credits + user.monthlyCredits + amount,
        reason: "daily",
        reference: `daily:${userId}:${day}`,
      })
      .onConflictDoNothing()
      .returning({ id: creditTransactions.id })
    if (saved.length === 0) return 0
    await tx.update(users).set({ credits: user.credits + amount }).where(eq(users.id, userId))
    return amount
  })
}

export async function hasProjectSlot(userId: number, plan: PlanId) {
  const maxProjects = PLANS[plan].maxProjects
  if (maxProjects === null) return true
  const [{ owned }] = await db.select({ owned: count() }).from(projects).where(eq(projects.userId, userId))
  return owned < maxProjects
}

export function assertProjectSlot(hasSlot: boolean, plan: PlanId) {
  const maxProjects = PLANS[plan].maxProjects
  if (!hasSlot && maxProjects !== null) throw projectLimitReached(maxProjects)
}

/** Checks for room again inside the transaction creating a project. The lock makes two requests at once take turns. */
export async function claimProjectSlot(tx: Transaction, userId: number) {
  const [owner] = await tx.select({ plan: users.plan }).from(users).where(eq(users.id, userId)).for("update")
  const maxProjects = PLANS[owner.plan].maxProjects
  if (maxProjects === null) return
  const [{ owned }] = await tx.select({ owned: count() }).from(projects).where(eq(projects.userId, userId))
  if (owned >= maxProjects) throw projectLimitReached(maxProjects)
}

/**
 * Sets the period credit pool to exactly `amount` (used on checkout / renewal).
 * Once per `reference`.
 */
export async function grantPeriodCredits(userId: number, amount: number, reference: string, reason: CreditReason = "weekly") {
  if (amount < 0) return false
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update")
    const saved = await tx
      .insert(creditTransactions)
      .values({
        userId,
        amount: amount - user.monthlyCredits,
        balanceAfter: user.credits + amount,
        reason,
        reference,
      })
      .onConflictDoNothing()
      .returning({ id: creditTransactions.id })
    if (saved.length === 0) return false
    await tx.update(users).set({ monthlyCredits: amount }).where(eq(users.id, userId))
    return true
  })
}

/**
 * Adds this week's credits onto the period pool so unused credits roll within
 * the month. Caps the pool at ~4 weeks. Idempotent per UTC week.
 * Returns how many credits were actually added.
 */
export async function ensureWeeklyCredits(userId: number, plan: PlanId) {
  if (!isPaidPlan(plan)) return 0
  const weekly = weeklyCreditsFor(plan)
  if (weekly <= 0) return 0
  const week = utcWeekKey()
  const monthCap = weekly * 4

  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update")
    const room = Math.max(0, monthCap - user.monthlyCredits)
    const add = Math.min(weekly, room)
    // Still record the week even when the pool is already at the monthly cap,
    // so we don't retry-add every request.
    const saved = await tx
      .insert(creditTransactions)
      .values({
        userId,
        amount: add,
        balanceAfter: user.credits + user.monthlyCredits + add,
        reason: "weekly",
        reference: `weekly:${userId}:${week}`,
      })
      .onConflictDoNothing()
      .returning({ id: creditTransactions.id })
    if (saved.length === 0) return 0
    if (add > 0) {
      await tx.update(users).set({ monthlyCredits: user.monthlyCredits + add }).where(eq(users.id, userId))
    }
    return add
  })
}

/**
 * First fill after checkout, or reset on invoice renewal: start the period with
 * one week's credits (further weeks add via ensureWeeklyCredits).
 */
export async function grantPlanCredits(userId: number, plan: PaidPlanId, reference: string) {
  const weekly = weeklyCreditsFor(plan)
  const week = utcWeekKey()
  // Renewal resets leftover period credits, then opens this week.
  const reset = await grantPeriodCredits(userId, weekly, reference, "renewal")
  if (!reset) return
  // Mark this week as already granted so ensureWeeklyCredits won't double-add.
  const [user] = await db.select().from(users).where(eq(users.id, userId))
  if (!user) return
  await db
    .insert(creditTransactions)
    .values({
      userId,
      amount: 0,
      balanceAfter: user.credits + user.monthlyCredits,
      reason: "weekly",
      reference: `weekly:${userId}:${week}`,
    })
    .onConflictDoNothing()
}

/** @deprecated Prefer grantPlanCredits — kept for older Bachs call sites during the switch. */
export async function grantMonthlyCredits(userId: number, reference: string) {
  const [user] = await db.select({ plan: users.plan }).from(users).where(eq(users.id, userId))
  if (!user || !isPaidPlan(user.plan)) return
  await grantPlanCredits(userId, user.plan, reference)
}

/** Puts someone on Free. Period credits go with the paid plan; permanent credits stay. */
export async function endProPlan(userId: number, reference: string) {
  await db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update")
    await tx
      .update(users)
      .set({ plan: "free", monthlyCredits: 0, stripeSubscriptionId: null, currentPeriodEnd: null, cancelAtPeriodEnd: false })
      .where(eq(users.id, userId))
    if (user.monthlyCredits === 0) return
    await tx
      .insert(creditTransactions)
      .values({ userId, amount: -user.monthlyCredits, balanceAfter: user.credits, reason: "plan-ended", reference })
      .onConflictDoNothing()
  })
}
