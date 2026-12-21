// Plan rules shared by the pricing page and upgrade prompts (client) and the limits they enforce (server).

import type { AppPlan } from "@/lib/agent-protocol"
import { APP_BUILD_FORMATS, type AppBuildFormat } from "@/lib/publish-protocol"

export const PLAN_IDS = ["free", "starter", "builder", "pro"] as const
export type PlanId = (typeof PLAN_IDS)[number]

export const PAID_PLAN_IDS = ["starter", "builder", "pro"] as const
export type PaidPlanId = (typeof PAID_PLAN_IDS)[number]

export function isPaidPlan(plan: PlanId): plan is PaidPlanId {
  return plan !== "free"
}

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === "string" && (PLAN_IDS as readonly string[]).includes(value)
}

export function isPaidPlanId(value: unknown): value is PaidPlanId {
  return typeof value === "string" && (PAID_PLAN_IDS as readonly string[]).includes(value)
}

/**
 * Credit economics (Nigeria-first, Tensor-style ladder):
 * - 1 credit ≈ ₦200 of billed app value (~$0.13 at ₦1,500/$).
 * - App value is 2× provider LLM cost.
 * - Paid plans are priced monthly in NGN; usage credits refill every UTC week.
 * - Builds reserve a screen/edit floor, then settle to token-based actual.
 */
export const NGN_PER_USD = 1500
export const CREDIT_NGN_VALUE = 200
export const CREDIT_USD_VALUE = CREDIT_NGN_VALUE / NGN_PER_USD
export const CREDIT_COST_MARKUP = 2

/** Welcome credits on signup (never expire). Daily free drip tops this up. */
export const FREE_SIGNUP_CREDITS = 20
/** Free plan: credits granted once per UTC day into the permanent pool. */
export const FREE_DAILY_CREDITS = 5
/** Cap on daily free grants in a UTC calendar month. */
export const FREE_DAILY_MONTHLY_CAP = 30

/**
 * Weekly credit refill for each paid plan (Tensor-style).
 * Unused credits roll within the billing month (capped at ~4 weeks).
 */
export const PLAN_WEEKLY_CREDITS: Record<PaidPlanId, number> = {
  starter: 8,
  builder: 20,
  pro: 40,
}

/** Monthly subscription price in naira. */
export const PLAN_PRICE_NGN: Record<PaidPlanId, number> = {
  starter: 2_000,
  builder: 5_000,
  pro: 10_000,
}

/**
 * One-time Starter launch pack: pay once, Starter access for 90 days, no auto-renew.
 * Metadata key on Bachs checkout: pack=starter-3mo.
 */
export const STARTER_PACK_PRICE_NGN = 3_999
export const STARTER_PACK_DAYS = 90
export const STARTER_PACK_ID = "starter-3mo" as const

export function starterPackPriceLabel() {
  return process.env.NEXT_PUBLIC_STARTER_PACK_PRICE_LABEL?.trim() || formatNgnPrice(STARTER_PACK_PRICE_NGN)
}

export function weeklyCreditsFor(plan: PlanId) {
  return isPaidPlan(plan) ? PLAN_WEEKLY_CREDITS[plan] : 0
}

/** About four weekly refills — for marketing copy only. */
export function approxMonthlyCredits(plan: PlanId) {
  return weeklyCreditsFor(plan) * 4
}

export function formatNgnPrice(amount: number) {
  return `₦${amount.toLocaleString("en-NG")}`
}

/** Prefer env labels only when they look like naira; ignore leftover USD ($20) from older deploys. */
function envPriceLabel(raw: string | undefined) {
  const label = raw?.trim()
  if (!label) return null
  if (/^\$|usd/i.test(label)) return null
  return label
}

export function planPriceLabel(plan: PaidPlanId) {
  const fromEnv =
    plan === "starter"
      ? envPriceLabel(process.env.NEXT_PUBLIC_STARTER_PRICE_LABEL)
      : plan === "builder"
        ? envPriceLabel(process.env.NEXT_PUBLIC_BUILDER_PRICE_LABEL)
        : envPriceLabel(process.env.NEXT_PUBLIC_PRO_PRICE_LABEL)
  return fromEnv || formatNgnPrice(PLAN_PRICE_NGN[plan])
}

/** @deprecated Prefer planPriceLabel("pro"). Kept so older imports keep working. */
export const PRO_PRICE_LABEL = planPriceLabel("pro")

/** @deprecated Prefer approxMonthlyCredits("pro") / weeklyCreditsFor. */
export const PRO_MONTHLY_CREDITS = PLAN_WEEKLY_CREDITS.pro * 4

/**
 * Prepaid floor per unfinished screen. Final charge settles up from token usage.
 */
export const SCREEN_CREDITS = 2
/** Prepaid floor for one chat-driven edit round (plus new screens if any). */
export const EDIT_CREDITS = 1
/** One Plan or Build mode planner message (Chat mode is free). */
export const PLAN_TURN_CREDITS = 1
export const IMAGE_CREDITS = 1
/** Images one app may generate during a build before it asks the person. */
export const AUTO_IMAGE_LIMIT = 7
export const SMALL_APP_CREDITS = 4 * SCREEN_CREDITS

/** One text reply from a generated app. */
export const AI_TEXT_CREDITS = 1
/** One voice transcription from a generated app. */
export const AI_VOICE_CREDITS = 1
/** One spoken line from a generated app. A longer passage is several lines. */
export const AI_SPEECH_CREDITS = 1
/** One photo question from a generated app, and one prompt drafted from a reference image. */
export const AI_VISION_CREDITS = 1
/** How many AI credits one app can spend in a UTC day, so a published app can't empty the account. */
export const AI_DAILY_CREDIT_CAP = 200

export const PLANS: Record<
  PlanId,
  {
    name: string
    maxProjects: number | null
    maxScreens: number
    /** Native store/file exports this plan may start. Website publish is separate. */
    nativeFormats: readonly AppBuildFormat[]
    tagline: string
  }
> = {
  free: {
    name: "Free",
    maxProjects: 2,
    maxScreens: 3,
    nativeFormats: [],
    tagline: "Try Dreamera on real ideas.",
  },
  starter: {
    name: "Starter",
    maxProjects: 3,
    maxScreens: 5,
    nativeFormats: ["apk"],
    tagline: "For trying Dreamera on real work.",
  },
  builder: {
    name: "Builder",
    maxProjects: null,
    maxScreens: 8,
    nativeFormats: ["apk", "aab"],
    tagline: "For building most days.",
  },
  pro: {
    name: "Pro",
    maxProjects: null,
    maxScreens: 10,
    nativeFormats: ["apk", "aab", "ipa"],
    tagline: "For shipping every day.",
  },
}

/** True when the plan can start at least one native (APK / AAB / IPA) build. */
export function hasNativePublish(plan: PlanId) {
  return PLANS[plan].nativeFormats.length > 0
}

/** @deprecated Prefer hasNativePublish — kept for older imports. */
export function nativePublishEnabled(plan: PlanId) {
  return hasNativePublish(plan)
}

export function canPublishFormat(plan: PlanId, format: AppBuildFormat) {
  return PLANS[plan].nativeFormats.includes(format)
}

/** Short feature line for pricing cards, or false when the plan has no native export. */
export function nativePublishFeature(plan: PlanId): string | false {
  const formats = PLANS[plan].nativeFormats
  if (formats.length === 0) return false
  if (formats.length === 1 && formats[0] === "apk") return "Export Android .apk"
  if (formats.includes("ipa")) return "Export Android + iOS (Play & App Store)"
  if (formats.includes("aab")) return "Export Android .apk and .aab (Google Play)"
  return "Export native app builds"
}

/** Cheapest plan that includes this file type. */
export function planForNativeFormat(format: AppBuildFormat): PaidPlanId {
  for (const plan of PAID_PLAN_IDS) {
    if (canPublishFormat(plan, format)) return plan
  }
  return "pro"
}

/** A limit the person ran into, which an upgrade prompt explains. API errors carry it as `code`. */
export const UPGRADE_REASONS = ["projects", "screens", "credits", "native-publish"] as const
export type UpgradeReason = (typeof UPGRADE_REASONS)[number]

export function isUpgradeReason(value: unknown): value is UpgradeReason {
  return UPGRADE_REASONS.includes(value as UpgradeReason)
}

/** Cheapest paid plan that unlocks any native publish — used when format is unknown. */
export function planForNativePublish(): PaidPlanId {
  return "starter"
}

export function assertAppBuildFormat(value: unknown): value is AppBuildFormat {
  return typeof value === "string" && (APP_BUILD_FORMATS as readonly string[]).includes(value)
}

/** Next paid plan above `plan`, or pro when already on top. */
export function suggestedUpgradePlan(plan: PlanId): PaidPlanId {
  if (plan === "free") return "starter"
  if (plan === "starter") return "builder"
  return "pro"
}

export const CREDIT_REASONS = [
  "build",
  "edit",
  "image",
  "ai",
  "refund",
  "renewal",
  "plan-ended",
  "admin",
  "plan",
  "settle",
  "daily",
  "weekly",
] as const
export type CreditReason = (typeof CREDIT_REASONS)[number]

/**
 * Prepaid reserve for a build of `plan`: each screen with no code yet, and the
 * edit round fee if it's one. After the build, usage settles to token cost.
 */
export function buildCost(plan: Pick<AppPlan, "screens" | "pendingChanges">, rows: { slug: string; code: string | null }[]) {
  const unbuilt = plan.screens.filter((screen) => !rows.some((row) => row.slug === screen.id && row.code)).length
  return unbuilt * SCREEN_CREDITS + (plan.pendingChanges ? EDIT_CREDITS : 0)
}

/** Provider USD → user credits at the published markup and credit face value. */
export function creditsFromProviderUsd(providerUsd: number) {
  if (!(providerUsd > 0)) return 0
  return Math.max(1, Math.ceil((providerUsd * CREDIT_COST_MARKUP) / CREDIT_USD_VALUE))
}

/** ISO week key in UTC, e.g. 2026-W15. */
export function utcWeekKey(date = new Date()) {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  // Thursday in current week decides the year.
  utc.setUTCDate(utc.getUTCDate() + 4 - (utc.getUTCDay() || 7))
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, "0")}`
}
