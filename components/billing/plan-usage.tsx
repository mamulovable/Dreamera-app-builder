"use client"

import Link from "next/link"
import { format } from "date-fns"
import { ArrowRightIcon, CoinsIcon, FolderIcon, SparklesIcon } from "lucide-react"

import type { SessionUser } from "@/lib/auth-client"
import {
  EDIT_CREDITS,
  FREE_DAILY_CREDITS,
  FREE_DAILY_MONTHLY_CAP,
  FREE_SIGNUP_CREDITS,
  PLANS,
  isPaidPlan,
  suggestedUpgradePlan,
  weeklyCreditsFor,
} from "@/lib/plans"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"

/** The person's plan and what's left of it. */
export function PlanUsage({ user, projectCount }: { user: SessionUser; projectCount: number }) {
  const paid = isPaidPlan(user.plan)
  const { maxProjects } = PLANS[user.plan]
  const allowance = paid ? weeklyCreditsFor(user.plan) : FREE_SIGNUP_CREDITS + FREE_DAILY_MONTHLY_CAP
  const low = user.credits < EDIT_CREDITS
  const projectsFull = maxProjects !== null && projectCount >= maxProjects
  const periodEnd = user.currentPeriodEnd && format(new Date(user.currentPeriodEnd), "MMM d")
  const upgrade = suggestedUpgradePlan(user.plan)

  return (
    <div className="grid gap-4 rounded-[2rem] border border-border/60 bg-card/70 p-5 shadow-[0_8px_32px_-12px_rgba(76,29,149,0.15)] backdrop-blur-xl sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-6">
      <div>
        <p className="text-xs text-muted-foreground">Current plan</p>
        <p className={cn("mt-1 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold", paid ? "bg-brand text-white" : "bg-brand/10 text-brand-dark")}>
          {paid && <SparklesIcon className="size-3.5" />}
          {PLANS[user.plan].name}
        </p>
      </div>

      <div className="min-w-0">
        <p className="flex items-center justify-between gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CoinsIcon className="size-4 text-brand" />
            {user.credits.toLocaleString()} credits left
          </span>
        </p>
        <Progress value={Math.min((user.credits / Math.max(allowance, 1)) * 100, 100)} aria-label="Credits left" className="mt-2" />
        <p className={cn("mt-1.5 text-xs", low ? "font-medium text-destructive" : "text-muted-foreground")}>
          {low
            ? "Not enough left for another change."
            : !paid
              ? `${FREE_DAILY_CREDITS} free credits drip each day (up to ${FREE_DAILY_MONTHLY_CAP}/mo). Permanent credits never expire.`
              : user.cancelAtPeriodEnd
                ? `Weekly credits end with ${PLANS[user.plan].name} on ${periodEnd}.`
                : `${weeklyCreditsFor(user.plan)} credits refill each week (unused roll until month end). Plan renews ${periodEnd ? `on ${periodEnd}` : "monthly"}.`}
        </p>
      </div>

      <div className="min-w-0">
        <p className="inline-flex items-center gap-1.5 text-sm font-medium">
          <FolderIcon className="size-4 text-brand" />
          {maxProjects === null ? `${projectCount} ${projectCount === 1 ? "project" : "projects"}` : `${Math.min(projectCount, maxProjects)} of ${maxProjects} projects`}
        </p>
        {maxProjects !== null && <Progress value={Math.min((projectCount / maxProjects) * 100, 100)} aria-label="Projects used" className="mt-2" />}
        <p className={cn("mt-1.5 text-xs", projectsFull ? "font-medium text-destructive" : "text-muted-foreground")}>
          {maxProjects === null ? "Unlimited on this plan." : projectsFull ? "You've used all your projects." : `Up to ${PLANS[user.plan].maxScreens} screens each.`}
        </p>
      </div>

      {user.plan === "pro" ? (
        <Button variant="outline" className="h-10 rounded-full px-4" render={<Link href="/pricing" />} nativeButton={false}>
          Manage plan
          <ArrowRightIcon />
        </Button>
      ) : (
        <Button
          className="h-10 rounded-full bg-brand px-4 text-white shadow-md shadow-brand/30 hover:opacity-95"
          render={<Link href="/pricing" />}
          nativeButton={false}
        >
          <SparklesIcon />
          Upgrade to {PLANS[upgrade].name}
        </Button>
      )}
    </div>
  )
}
