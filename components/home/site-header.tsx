"use client"

import Link from "next/link"
import * as React from "react"
import {
  CoinsIcon,
  FolderIcon,
  GaugeIcon,
  Loader2Icon,
  LogOutIcon,
  MenuIcon,
  SettingsIcon,
  ShieldIcon,
  SparklesIcon,
} from "lucide-react"

import { useAuth, type SessionUser } from "@/lib/auth-client"
import { PLANS, isPaidPlan, type PlanId } from "@/lib/plans"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { Logo } from "@/components/home/logo"
import { useSignInDialog } from "@/components/home/sign-in-dialog"
import { ThemeToggle } from "@/components/theme-toggle"

const NAV_LINKS = [
  { label: "How it works", href: "/#steps" },
  { label: "Explore", href: "/#possible" },
  { label: "Why Dreamera", href: "/#why" },
  { label: "Pricing", href: "/pricing" },
]

export function SiteHeader() {
  const { user, isPending } = useAuth()
  const { openSignIn } = useSignInDialog()
  const navLinks = user ? NAV_LINKS.filter((link) => link.href === "/pricing") : NAV_LINKS

  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/70 px-3 backdrop-blur-xl sm:px-6">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4">
        <div className="flex items-center gap-8">
          <Link href="/" aria-label="Dreamera home">
            <Logo className="size-8 rounded-full" />
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {navLinks.map((link) => (
              <Link
                key={link.label}
                href={link.href}
                className="rounded-full px-3.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-brand/10 hover:text-brand-dark"
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <ThemeToggle />
          {isPending ? (
            <Skeleton className="size-10 rounded-full" />
          ) : user ? (
            <>
              <CreditsBadge credits={user.credits} plan={user.plan} />
              <UserMenu user={user} />
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                size="lg"
                className="hidden h-10 rounded-full px-4 sm:inline-flex"
                onClick={() => openSignIn("sign-in")}
              >
                Sign in
              </Button>
              <Button
                size="lg"
                className="h-10 rounded-full bg-foreground px-5 text-background shadow-md shadow-black/10 transition-transform hover:scale-[1.03] hover:bg-foreground/90"
                nativeButton={false}
                render={<Link href="/#composer" />}
              >
                Start dreaming
              </Button>
            </>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="rounded-full md:hidden"
                  aria-label="Open menu"
                />
              }
            >
              <MenuIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-2xl">
              {navLinks.map((link) => (
                <DropdownMenuItem
                  key={link.label}
                  render={<Link href={link.href} />}
                  className="py-2"
                >
                  {link.label}
                </DropdownMenuItem>
              ))}
              {!user && !isPending && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="py-2"
                    onClick={() => openSignIn("sign-in")}
                  >
                    Sign in
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  )
}

function CreditsBadge({ credits, plan }: { credits: number; plan: PlanId }) {
  return (
    <Link
      href="/pricing"
      title={`${credits} credits remaining on the ${PLANS[plan].name} plan`}
      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-brand/10 px-3 text-sm font-medium text-brand-dark transition-colors hover:bg-brand/15"
    >
      <CoinsIcon className="size-4" />
      {credits.toLocaleString()}
      <span className="sr-only sm:not-sr-only">credits</span>
    </Link>
  )
}

function UserMenu({ user }: { user: SessionUser }) {
  const { signOut } = useAuth()
  const [signingOut, setSigningOut] = React.useState(false)
  const { name, email, image, plan } = user
  const initials = name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        aria-label="Open account menu"
      >
        <Avatar size="lg" className="size-10 ring-2 ring-background">
          {image && <AvatarImage src={image} alt={name} />}
          <AvatarFallback className="bg-linear-to-br from-brand/10 to-brand/20 font-medium text-brand-dark">
            {initials}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 rounded-2xl">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2 py-1.5">
            <p className="truncate text-sm font-medium text-foreground">
              {name}
            </p>
            <p className="truncate text-xs font-normal">{email}</p>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="py-2" render={<Link href="/pricing" />}>
          <SparklesIcon />
          {isPaidPlan(plan) ? `Manage ${PLANS[plan].name} plan` : "Upgrade plan"}
        </DropdownMenuItem>
        <DropdownMenuItem className="py-2" render={<Link href="/billing" />}>
          <GaugeIcon />
          Usage &amp; billing
        </DropdownMenuItem>
        <DropdownMenuItem
          className="py-2"
          render={<Link href="/#projects" />}
        >
          <FolderIcon />
          My projects
        </DropdownMenuItem>
        {user.isAdmin && (
          <DropdownMenuItem className="py-2" render={<Link href="/admin" />}>
            <ShieldIcon />
            Admin
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="py-2">
          <SettingsIcon />
          Settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          className="py-2"
          disabled={signingOut}
          onClick={async () => {
            setSigningOut(true)
            await signOut()
            setSigningOut(false)
          }}
        >
          {signingOut ? <Loader2Icon className="animate-spin" /> : <LogOutIcon />}
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
