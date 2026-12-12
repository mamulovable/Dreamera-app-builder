// Plan rules shared by the pricing page and upgrade prompts (client) and the limits they enforce (server).

import type { AppPlan } from "@/lib/agent-protocol"

export const PLAN_IDS = ["free", "pro"] as const
export type PlanId = (typeof PLAN_IDS)[number]

/**
 * Credit economics (hybrid / Lovable-style):
 * - Pro is $20 for 100 credits → each credit is worth $0.20 of billed app value.
 * - App value is 2× provider LLM cost (same markup as admin token-cost).
 * - Builds reserve a screen/edit floor up front, then settle to token-based actual.
 * - Full Pro usage ≈ $10 provider COGS → ~$10 gross margin.
 */
export const CREDIT_USD_VALUE = 0.2
export const CREDIT_COST_MARKUP = 2

/** Welcome credits on signup (never expire). Daily free drip tops this up. */
export const FREE_SIGNUP_CREDITS = 20
/** Free plan: credits granted once per UTC day into the permanent pool. */
export const FREE_DAILY_CREDITS = 5
/** Cap on daily free grants in a UTC calendar month (Lovable-style drip). */
export const FREE_DAILY_MONTHLY_CAP = 30
/** Replaces what's left of the last month's at each renewal. */
export const PRO_MONTHLY_CREDITS = 100

/**
 * Prepaid floor per unfinished screen. Final charge settles up from token usage.
 * At $0.20/credit this reserves ~$0.40 of work before the model runs.
 */
export const SCREEN_CREDITS = 2
/** Prepaid floor for one chat-driven edit round (plus new screens if any). */
export const EDIT_CREDITS = 1
/** One Plan or Build mode planner message (Chat mode is free). */
export const PLAN_TURN_CREDITS = 1
export const IMAGE_CREDITS = 1
export const SMALL_APP_CREDITS = 4 * SCREEN_CREDITS

/** One text reply from a generated app. */
export const AI_TEXT_CREDITS = 1
/** One voice transcription from a generated app. */
export const AI_VOICE_CREDITS = 1
/** One spoken line from a generated app. A longer passage is several lines. */
export const AI_SPEECH_CREDITS = 1
/** One photo question from a generated app. */
export const AI_VISION_CREDITS = 2
/** How many AI credits one app can spend in a UTC day, so a published app can't empty the account. */
export const AI_DAILY_CREDIT_CAP = 200

export const PLANS: Record<PlanId, { name: string; maxProjects: number | null; maxScreens: number; nativePublish: boolean }> = {
  free: { name: "Free", maxProjects: 2, maxScreens: 5, nativePublish: false },
  pro: { name: "Pro", maxProjects: null, maxScreens: 10, nativePublish: true },
}

/** Shown on the pricing page. Keep it the same as the Bachs Pro product. */
export const PRO_PRICE_LABEL = process.env.NEXT_PUBLIC_PRO_PRICE_LABEL || "$20"

/** A limit the person ran into, which an upgrade prompt explains. API errors carry it as `code`. */
export const UPGRADE_REASONS = ["projects", "screens", "credits", "native-publish"] as const
export type UpgradeReason = (typeof UPGRADE_REASONS)[number]

export function isUpgradeReason(value: unknown): value is UpgradeReason {
  return UPGRADE_REASONS.includes(value as UpgradeReason)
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
] as const
export type CreditReason = (typeof CREDIT_REASONS)[number]

/**
 * Prepaid reserve for a build of `plan`: each screen with no code yet, and the
 * edit round fee if it's one. After the build, usage settles to token cost
 * (at least this floor for finished work).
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
