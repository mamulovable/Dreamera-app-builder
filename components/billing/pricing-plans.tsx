"use client"

import Link from "next/link"
import * as React from "react"
import { format } from "date-fns"
import { CheckIcon, Loader2Icon, MinusIcon, SparklesIcon } from "lucide-react"

import { useAuth } from "@/lib/auth-client"
import {
  FREE_DAILY_CREDITS,
  FREE_DAILY_MONTHLY_CAP,
  FREE_SIGNUP_CREDITS,
  PAID_PLAN_IDS,
  PLANS,
  STARTER_PACK_DAYS,
  STARTER_PACK_ID,
  approxMonthlyCredits,
  isPaidPlan,
  nativePublishFeature,
  planPriceLabel,
  starterPackPriceLabel,
  weeklyCreditsFor,
  type PlanId,
} from "@/lib/plans"
import { cn } from "@/lib/utils"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useBillingRedirect } from "@/components/billing/upgrade-dialog"
import { useSignInDialog } from "@/components/home/sign-in-dialog"

function planFeatures(plan: PlanId): (string | false)[] {
  if (plan === "free") {
    return [
      `${FREE_SIGNUP_CREDITS} welcome + ${FREE_DAILY_CREDITS}/day (up to ${FREE_DAILY_MONTHLY_CAP}/mo)`,
      "Usage settles to real build work",
      `${PLANS.free.maxProjects} projects`,
      `Up to ${PLANS.free.maxScreens} screens per project`,
      "Publish as a website",
      false,
    ]
  }
  const weekly = weeklyCreditsFor(plan)
  return [
    `${weekly} credits every week (~${approxMonthlyCredits(plan)}/mo)`,
    plan === "starter"
      ? "Pay once for 3 months — no auto-renew"
      : plan === "builder"
        ? "2× the usage of Starter"
        : "About 6× Starter usage",
    PLANS[plan].maxProjects === null ? "Unlimited projects" : `${PLANS[plan].maxProjects} projects`,
    `Up to ${PLANS[plan].maxScreens} screens per project`,
    "Publish as a website",
    nativePublishFeature(plan),
  ]
}

/** `checkout` is set when the browser has just come back from Bachs. `reference` is that checkout. */
export function PricingPlans({ checkout, reference, canceled }: { checkout: boolean; reference: string | null; canceled: boolean }) {
  const { user, isPending, refresh } = useAuth()
  const { redirect, pending, error: redirectError } = useBillingRedirect()
  const { openSignIn } = useSignInDialog()
  const [waitingForPayment, setWaitingForPayment] = React.useState(checkout)
  const [changing, setChanging] = React.useState(false)
  const [changeError, setChangeError] = React.useState<string | null>(null)
  const [confirmDowngrade, setConfirmDowngrade] = React.useState(false)
  const [paymentFailed, setPaymentFailed] = React.useState(false)

  const paid = user ? isPaidPlan(user.plan) : false

  React.useEffect(() => {
    if (!waitingForPayment) return
    if (paid) return setWaitingForPayment(false)
    let stopped = false
    const tick = async () => {
      if (reference) {
        const response = await fetch("/api/billing", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "confirm", reference }),
        }).catch(() => null)
        const confirmed = await response?.json().catch(() => null)
        if (confirmed?.status === "failed") {
          if (!stopped) {
            setPaymentFailed(true)
            setWaitingForPayment(false)
          }
          return
        }
      }
      if (!stopped) await refresh()
    }
    void tick()
    const timer = setInterval(() => void tick(), 2000)
    const giveUp = setTimeout(() => setWaitingForPayment(false), 30_000)
    return () => {
      stopped = true
      clearInterval(timer)
      clearTimeout(giveUp)
    }
  }, [paid, reference, refresh, waitingForPayment])

  async function change(action: "downgrade" | "keep-pro") {
    setChanging(true)
    setChangeError(null)
    const response = await fetch("/api/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch(() => null)
    const body = await response?.json().catch(() => null)
    if (response?.ok && body?.url) {
      window.location.href = body.url
      return
    }
    if (response?.ok) {
      await refresh()
    } else {
      setChangeError(body?.error ?? "Couldn't reach the server. Check your connection and try again.")
    }
    setChanging(false)
    setConfirmDowngrade(false)
  }

  const endsOn = user?.currentPeriodEnd ? format(new Date(user.currentPeriodEnd), "MMMM d, yyyy") : null
  const error = redirectError ?? changeError
  const currentName = user ? PLANS[user.plan].name : null

  return (
    <div className="space-y-6">
      {checkout && (waitingForPayment || paid) && (
        <p role="status" className="mx-auto flex w-fit items-center gap-2 rounded-full bg-brand/10 px-4 py-2 text-sm font-medium text-brand-dark">
          {paid ? <CheckIcon className="size-4" /> : <Loader2Icon className="size-4 animate-spin" />}
          {paid ? `Welcome to ${currentName}! Your weekly credits are ready.` : "Confirming your payment…"}
        </p>
      )}
      {checkout && !waitingForPayment && !paid && !isPending && (
        <p role="status" className="mx-auto w-fit rounded-full bg-amber-500/10 px-4 py-2 text-sm font-medium text-amber-800">
          Your payment is still being confirmed. This page will update once it&apos;s through.
        </p>
      )}
      {paymentFailed && (
        <p role="alert" className="mx-auto w-fit rounded-full bg-destructive/10 px-4 py-2 text-sm text-destructive">
          The payment didn&apos;t go through. You can try again.
        </p>
      )}
      {canceled && !checkout && !paymentFailed && (
        <p role="status" className="mx-auto w-fit rounded-full bg-muted px-4 py-2 text-sm text-muted-foreground">
          The payment was canceled. You can upgrade whenever you&apos;re ready.
        </p>
      )}
      {error && (
        <p role="alert" className="mx-auto w-fit rounded-full bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <p className="text-center text-sm text-muted-foreground">
        Start with the Starter launch pack ({starterPackPriceLabel()} for {STARTER_PACK_DAYS} days, pay once). Monthly plans refill
        credits every week — unused credits roll until month end.
      </p>

      <div className="mx-auto grid max-w-6xl items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <PlanCard
          plan="free"
          current={!isPending && !!user && !paid}
          price="₦0"
          period="forever"
          action={
            isPending ? (
              <Skeleton className="h-11 rounded-full" />
            ) : !user ? (
              <Button variant="outline" className="h-11 w-full rounded-full" onClick={() => openSignIn("sign-up")}>
                Get started free
              </Button>
            ) : !paid ? (
              <Button variant="outline" className="h-11 w-full rounded-full" render={<Link href="/" />} nativeButton={false}>
                Build an app
              </Button>
            ) : user.cancelAtPeriodEnd ? (
              <p className="flex h-11 items-center justify-center text-center text-sm text-muted-foreground">Your plan moves here on {endsOn}</p>
            ) : (
              <Button variant="outline" className="h-11 w-full rounded-full" disabled={changing} onClick={() => setConfirmDowngrade(true)}>
                Downgrade to Free
              </Button>
            )
          }
        />

        {PAID_PLAN_IDS.map((plan) => {
          const featured = plan === "starter"
          const isCurrent = user?.plan === plan
          const packPrice = starterPackPriceLabel()
          return (
            <PlanCard
              key={plan}
              plan={plan}
              featured={featured}
              current={isCurrent}
              price={plan === "starter" ? packPrice : planPriceLabel(plan)}
              period={plan === "starter" ? "for 3 months" : "per month"}
              badge={plan === "starter" ? "Launch offer" : undefined}
              action={
                isPending ? (
                  <Skeleton className="h-11 rounded-full" />
                ) : !user ? (
                  <div className="space-y-2">
                    <Button
                      className={cn("h-11 w-full rounded-full", featured ? "bg-white text-brand-dark hover:bg-white/90" : "bg-brand text-white hover:opacity-95")}
                      onClick={() => openSignIn("sign-up")}
                    >
                      <SparklesIcon />
                      {plan === "starter" ? "Grab the launch pack" : `Sign up for ${PLANS[plan].name}`}
                    </Button>
                    {plan === "starter" && (
                      <p className={cn("text-center text-xs", featured ? "text-white/80" : "text-muted-foreground")}>
                        Pay once · no auto-renew · or {planPriceLabel("starter")}/mo
                      </p>
                    )}
                  </div>
                ) : isCurrent ? (
                  <div className="space-y-2">
                    {user.cancelAtPeriodEnd ? (
                      <Button
                        className={cn("h-11 w-full rounded-full", featured ? "bg-white text-brand-dark hover:bg-white/90" : "bg-brand text-white hover:opacity-95")}
                        disabled={changing}
                        onClick={() => void change("keep-pro")}
                      >
                        {changing && <Loader2Icon className="animate-spin" />}
                        Keep {PLANS[plan].name}
                      </Button>
                    ) : (
                      <Button
                        className={cn("h-11 w-full rounded-full", featured ? "bg-white text-brand-dark hover:bg-white/90" : "bg-brand text-white hover:opacity-95")}
                        disabled={pending}
                        onClick={() => void redirect("manage")}
                      >
                        {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
                        Manage billing
                      </Button>
                    )}
                    {endsOn && (
                      <p className={cn("text-center text-xs", featured ? "text-white/80" : "text-muted-foreground")}>
                        {user.cancelAtPeriodEnd ? `Ends on ${endsOn}` : `Paid through ${endsOn}`}
                      </p>
                    )}
                  </div>
                ) : paid ? (
                  <Button
                    variant={featured ? "secondary" : "outline"}
                    className={cn("h-11 w-full rounded-full", featured && "bg-white/15 text-white hover:bg-white/25")}
                    disabled={pending}
                    onClick={() => void redirect("manage")}
                  >
                    {pending ? <Loader2Icon className="animate-spin" /> : null}
                    Change plan
                  </Button>
                ) : plan === "starter" ? (
                  <div className="space-y-2">
                    <Button
                      className={cn("h-11 w-full rounded-full", featured ? "bg-white text-brand-dark hover:bg-white/90" : "bg-brand text-white hover:opacity-95")}
                      disabled={pending}
                      onClick={() => void redirect("upgrade", "starter", { pack: STARTER_PACK_ID })}
                    >
                      {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
                      Get launch pack — {packPrice}
                    </Button>
                    <Button
                      variant={featured ? "secondary" : "ghost"}
                      className={cn(
                        "h-9 w-full rounded-full text-xs",
                        featured ? "bg-white/15 text-white hover:bg-white/25" : "text-muted-foreground"
                      )}
                      disabled={pending}
                      onClick={() => void redirect("upgrade", "starter")}
                    >
                      Or {planPriceLabel("starter")}/month
                    </Button>
                  </div>
                ) : (
                  <Button
                    className={cn("h-11 w-full rounded-full", featured ? "bg-white text-brand-dark hover:bg-white/90" : "bg-brand text-white hover:opacity-95")}
                    disabled={pending}
                    onClick={() => void redirect("upgrade", plan)}
                  >
                    {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
                    Upgrade to {PLANS[plan].name}
                  </Button>
                )
              }
            />
          )
        })}
      </div>

      <AlertDialog open={confirmDowngrade} onOpenChange={setConfirmDowngrade}>
        <AlertDialogContent className="rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Downgrade to Free?</AlertDialogTitle>
            <AlertDialogDescription>
              You&apos;ll keep {currentName} until {endsOn ?? "the end of this billing period"}, and won&apos;t be charged again.
              Then weekly credits and native exports end, and you can&apos;t start new projects beyond {PLANS.free.maxProjects}.
              The projects you&apos;ve already made stay yours.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Keep plan</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full"
              disabled={changing}
              onClick={(event) => {
                event.preventDefault()
                void change("downgrade")
              }}
            >
              {changing && <Loader2Icon className="animate-spin" />}
              Downgrade
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function PlanCard({
  plan,
  featured = false,
  current,
  price,
  period,
  badge,
  action,
}: {
  plan: PlanId
  featured?: boolean
  current: boolean
  price: string
  period: string
  badge?: string
  action: React.ReactNode
}) {
  const features = planFeatures(plan)
  return (
    <section
      aria-label={`${PLANS[plan].name} plan`}
      className={cn(
        "relative flex flex-col gap-6 rounded-[2rem] p-6",
        featured
          ? "bg-brand text-white shadow-xl shadow-brand/30"
          : "border border-border/60 bg-card/70 shadow-[0_8px_32px_-12px_rgba(76,29,149,0.15)] backdrop-blur-xl"
      )}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">{PLANS[plan].name}</h2>
          {badge ? (
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", featured ? "bg-white/20" : "bg-brand/10 text-brand-dark")}>
              {badge}
            </span>
          ) : featured ? (
            <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-medium">Recommended</span>
          ) : null}
          {current && !featured && !badge && (
            <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-xs font-medium text-brand-dark">Current</span>
          )}
          {current && (featured || badge) && <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-medium">Current</span>}
        </div>
        <p className={cn("mt-1 text-sm", featured ? "text-white/85" : "text-muted-foreground")}>{PLANS[plan].tagline}</p>
        <p className="mt-5 flex items-baseline gap-1.5">
          <span className="text-4xl font-semibold tracking-tight">{price}</span>
          <span className={cn("text-sm", featured ? "text-white/80" : "text-muted-foreground")}>{period}</span>
        </p>
      </div>

      {action}

      <ul className="space-y-3">
        {features.map((value, index) => (
          <li key={`${plan}-${index}`} className={cn("flex gap-2.5 text-sm", !value && (featured ? "text-white/70" : "text-muted-foreground"))}>
            <span
              className={cn(
                "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
                featured ? "bg-white/20" : value ? "bg-brand/10 text-brand-dark" : "bg-muted"
              )}
            >
              {value ? <CheckIcon className="size-3" /> : <MinusIcon className="size-3" />}
            </span>
            {value || "No iOS or Android export"}
          </li>
        ))}
      </ul>
    </section>
  )
}
