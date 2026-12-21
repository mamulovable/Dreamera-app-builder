import type { Metadata } from "next"

import { PricingPlans } from "@/components/billing/pricing-plans"
import { SignInDialogProvider } from "@/components/home/sign-in-dialog"
import { SiteFooter } from "@/components/home/site-footer"
import { SiteHeader } from "@/components/home/site-header"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { confirmCheckout } from "@/lib/billing/bachs"
import {
  EDIT_CREDITS,
  FREE_DAILY_CREDITS,
  FREE_DAILY_MONTHLY_CAP,
  IMAGE_CREDITS,
  PLAN_TURN_CREDITS,
  PLAN_WEEKLY_CREDITS,
  PLANS,
  SCREEN_CREDITS,
  SMALL_APP_CREDITS,
  STARTER_PACK_DAYS,
  formatNgnPrice,
  planPriceLabel,
  starterPackPriceLabel,
} from "@/lib/plans"
import { getCurrentUser } from "@/lib/session"

export const metadata: Metadata = {
  title: "Pricing — Dreamera",
  description: "Start free in naira. Starter, Builder, and Pro plans with weekly credit refills for building apps with AI.",
}

const CREDIT_COSTS = [
  { value: `${PLAN_TURN_CREDITS}`, label: "A Plan/Build message", detail: "Chat mode stays free" },
  { value: `${SMALL_APP_CREDITS}+`, label: "Small app (reserve)", detail: `4 screens × ${SCREEN_CREDITS}, then settles to work done` },
  { value: `${EDIT_CREDITS}+`, label: "An edit (reserve)", detail: "Settles up if the work is heavier" },
  { value: `${IMAGE_CREDITS}`, label: "An AI image", detail: "Generated for a build, drafted from a reference photo when you ask, or made in edit mode" },
]

const QUESTIONS = [
  {
    question: "When are credits used?",
    answer: `Plan and Build mode messages cost ${PLAN_TURN_CREDITS} credit each. When a build starts we reserve ${SCREEN_CREDITS} credits per new screen and ${EDIT_CREDITS} per edit round, then settle to the real model work — complex apps cost more than simple ones. Unused reserve comes back; Chat mode is free.`,
  },
  {
    question: "How do weekly credits work?",
    answer: `Paid plans are priced monthly in naira (${planPriceLabel("starter")} / ${planPriceLabel("builder")} / ${planPriceLabel("pro")}). Credits refill every UTC week — Starter ${PLAN_WEEKLY_CREDITS.starter}, Builder ${PLAN_WEEKLY_CREDITS.builder}, Pro ${PLAN_WEEKLY_CREDITS.pro} — and unused credits roll until month end. Free gets ${FREE_DAILY_CREDITS}/day (up to ${FREE_DAILY_MONTHLY_CAP}/mo) that never expire, with up to ${PLANS.free.maxScreens} screens per project.`,
  },
  {
    question: "What is the Starter launch pack?",
    answer: `Pay ${starterPackPriceLabel()} once for ${STARTER_PACK_DAYS} days of Starter — same weekly credits and limits, no auto-renew. When the pack ends you move to Free (or upgrade to a monthly plan). You can also subscribe to Starter monthly at ${planPriceLabel("starter")}/mo.`,
  },
  {
    question: "Can I downgrade at any time?",
    answer: `Yes. You keep your paid plan until the end of the period you've paid for, and then move to Free. Your projects stay yours, even if you have more than ${PLANS.free.maxProjects}, but you can't start new ones beyond that.`,
  },
  {
    question: "Can I publish on Free or Starter?",
    answer:
      "Every plan can publish as a website. Starter also exports Android .apk. Builder adds Google Play (.aab). Pro adds iOS .ipa for the App Store.",
  },
]

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ checkout?: string; checkout_id?: string }> }) {
  const { checkout, checkout_id: checkoutId } = await searchParams
  if (checkoutId) {
    const user = await getCurrentUser().catch(() => null)
    if (user) await confirmCheckout(user.id, checkoutId).catch((cause) => console.error("Confirming a Bachs payment failed", cause))
  }

  return (
    <SignInDialogProvider>
      <div className="relative min-h-screen overflow-x-hidden bg-background">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[700px] overflow-hidden">
          <div className="absolute -top-40 left-1/2 size-[520px] -translate-x-[110%] animate-blob rounded-full bg-brand/25 blur-[100px]" />
          <div className="absolute -top-20 left-1/2 size-[480px] translate-x-[10%] animate-blob rounded-full bg-brand-accent/20 blur-[100px] [animation-delay:-6s]" />
          <div className="absolute inset-x-0 bottom-0 h-40 bg-linear-to-b from-transparent to-background" />
        </div>

        <SiteHeader />

        <main className="relative mx-auto max-w-6xl px-4 pb-24 sm:px-6">
          <section className="mx-auto max-w-2xl pt-14 pb-10 text-center sm:pt-20">
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Simple pricing in naira</h1>
            <p className="mt-5 text-base text-pretty text-muted-foreground sm:text-lg">
              Start free from {formatNgnPrice(0)}. Paid plans from {planPriceLabel("starter")}/month — usage refills every week.
            </p>
          </section>

          <PricingPlans checkout={Boolean(checkoutId)} reference={checkoutId ?? null} canceled={checkout === "cancel"} />

          <section aria-labelledby="credit-costs" className="mx-auto mt-20 max-w-4xl">
            <h2 id="credit-costs" className="text-center text-2xl font-semibold tracking-tight">
              How credits work
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-center text-sm text-muted-foreground">
              Credits track real build work. Light edits stay cheap; big, feature-heavy builds settle higher.
            </p>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {CREDIT_COSTS.map(({ value, label, detail }) => (
                <li key={label} className="rounded-3xl border border-border/60 bg-card/70 p-5">
                  <p className="text-3xl font-semibold tracking-tight text-brand-dark">{value}</p>
                  <p className="mt-2 text-sm font-medium">{label}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="questions" className="mx-auto mt-20 max-w-2xl">
            <h2 id="questions" className="text-center text-2xl font-semibold tracking-tight">
              Questions
            </h2>
            <Accordion className="mt-6">
              {QUESTIONS.map(({ question, answer }) => (
                <AccordionItem key={question} value={question}>
                  <AccordionTrigger>{question}</AccordionTrigger>
                  <AccordionContent>{answer}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </section>
        </main>

        <SiteFooter />
      </div>
    </SignInDialogProvider>
  )
}
