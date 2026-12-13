"use client"

import * as React from "react"
import { formatDistanceToNow } from "date-fns"
import {
  BellIcon,
  ExternalLinkIcon,
  Loader2Icon,
  MailIcon,
  RocketIcon,
  SparklesIcon,
  UsersIcon,
  GlobeIcon,
  CloudIcon,
  DatabaseIcon,
} from "lucide-react"

import Link from "next/link"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import type { OpsSummary } from "@/lib/ops/summary"
import { PLANS } from "@/lib/plans"
import type { PowerId } from "@/lib/powers/protocol"
import { cn } from "@/lib/utils"

export function OpsDialog({
  projectId,
  open,
  onOpenChange,
  onOpenPublish,
  onOpenBackend,
  onOpenPowers,
}: {
  projectId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenPublish: () => void
  onOpenBackend: () => void
  onOpenPowers: (powerId?: PowerId) => void
}) {
  const [ops, setOps] = React.useState<OpsSummary | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [subject, setSubject] = React.useState("")
  const [body, setBody] = React.useState("")
  const [confirmSend, setConfirmSend] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const [sendResult, setSendResult] = React.useState<string | null>(null)
  const [sendError, setSendError] = React.useState<string | null>(null)
  const [pushTitle, setPushTitle] = React.useState("")
  const [pushBody, setPushBody] = React.useState("")
  const [confirmPush, setConfirmPush] = React.useState(false)
  const [pushing, setPushing] = React.useState(false)
  const [pushResult, setPushResult] = React.useState<string | null>(null)
  const [pushError, setPushError] = React.useState<string | null>(null)
  const [inboxTitle, setInboxTitle] = React.useState("")
  const [inboxBody, setInboxBody] = React.useState("")
  const [confirmInbox, setConfirmInbox] = React.useState(false)
  const [inboxSending, setInboxSending] = React.useState(false)
  const [inboxResult, setInboxResult] = React.useState<string | null>(null)
  const [inboxError, setInboxError] = React.useState<string | null>(null)
  const [enablingInbox, setEnablingInbox] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    const response = await fetch(`/api/projects/${projectId}/ops`, { cache: "no-store" }).catch(() => null)
    const payload = await response?.json().catch(() => null)
    setLoading(false)
    if (!response?.ok) {
      setOps(null)
      setError(payload?.error ?? "We couldn't load App Ops. Please try again.")
      return
    }
    setOps(payload as OpsSummary)
  }, [projectId])

  React.useEffect(() => {
    if (!open) return
    setSendResult(null)
    setSendError(null)
    setConfirmSend(false)
    setPushResult(null)
    setPushError(null)
    setConfirmPush(false)
    setInboxResult(null)
    setInboxError(null)
    setConfirmInbox(false)
    void load()
  }, [open, load])

  async function sendBroadcast() {
    setSending(true)
    setSendError(null)
    setSendResult(null)
    const response = await fetch(`/api/projects/${projectId}/ops/broadcast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject, text: body, confirm: true }),
    }).catch(() => null)
    const payload = await response?.json().catch(() => null)
    setSending(false)
    if (!response?.ok) {
      setSendError(payload?.error ?? "Couldn't send that broadcast.")
      return
    }
    setConfirmSend(false)
    setSubject("")
    setBody("")
    setSendResult(
      `Sent to ${payload.sent} of ${payload.total}${payload.failed ? ` (${payload.failed} failed)` : ""}.`
    )
  }

  async function sendPush() {
    setPushing(true)
    setPushError(null)
    setPushResult(null)
    const response = await fetch(`/api/projects/${projectId}/ops/push`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: pushTitle, body: pushBody, confirm: true }),
    }).catch(() => null)
    const payload = await response?.json().catch(() => null)
    setPushing(false)
    if (!response?.ok) {
      setPushError(payload?.error ?? "Couldn't send that push.")
      return
    }
    setConfirmPush(false)
    setPushTitle("")
    setPushBody("")
    setPushResult(
      `Accepted ${payload.accepted} of ${payload.total}${payload.failed ? ` (${payload.failed} failed)` : ""}. Also posted in the app inbox.`
    )
    void load()
  }

  async function enableInbox() {
    setEnablingInbox(true)
    setInboxError(null)
    const response = await fetch(`/api/projects/${projectId}/ops/inbox`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "enable" }),
    }).catch(() => null)
    const payload = await response?.json().catch(() => null)
    setEnablingInbox(false)
    if (!response?.ok) {
      setInboxError(payload?.error ?? "Couldn't enable the in-app inbox.")
      return
    }
    setInboxResult("Inbox is on. Preview now has the bell — republish if you already shipped a native build.")
    void load()
  }

  async function sendInbox() {
    setInboxSending(true)
    setInboxError(null)
    setInboxResult(null)
    const response = await fetch(`/api/projects/${projectId}/ops/inbox`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: inboxTitle, body: inboxBody, confirm: true }),
    }).catch(() => null)
    const payload = await response?.json().catch(() => null)
    setInboxSending(false)
    if (!response?.ok) {
      setInboxError(payload?.error ?? "Couldn't post that in-app notification.")
      return
    }
    setConfirmInbox(false)
    setInboxTitle("")
    setInboxBody("")
    setInboxResult("Posted to the in-app inbox. Customers see it when they open the app.")
    void load()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] gap-5 overflow-y-auto rounded-3xl p-6 sm:max-w-lg">
        <DialogHeader className="flex-row items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-brand/15 to-brand-accent/15 text-brand">
            <UsersIcon className="size-5" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <DialogTitle className="text-base font-semibold tracking-tight">App Ops</DialogTitle>
            <DialogDescription>Live site, customers, email, in-app inbox, and push — on Starter and up.</DialogDescription>
          </div>
        </DialogHeader>

        {loading && !ops ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" />
            Loading…
          </p>
        ) : error && !ops ? (
          <div className="space-y-3">
            <p role="alert" className="rounded-2xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
            <Button variant="outline" className="h-10 w-full rounded-full" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : ops && !ops.paid ? (
          <div className="space-y-4">
            <p className="rounded-2xl border border-brand/25 bg-brand/5 px-3 py-3 text-sm leading-relaxed text-muted-foreground">
              {ops.usersHint ?? "Upgrade to Starter to manage customers and email them after you ship."}
            </p>
            <Button
              className="h-10 w-full rounded-full bg-brand text-white shadow-md shadow-brand/30 hover:opacity-95"
              render={<Link href="/pricing" />}
              nativeButton={false}
              onClick={() => onOpenChange(false)}
            >
              <SparklesIcon />
              See Starter plans
            </Button>
          </div>
        ) : ops ? (
          <div className="space-y-5">
            <section className="space-y-2">
              <h3 className="text-sm font-medium">Live app</h3>
              <div className="rounded-2xl border border-border/60 px-3 py-3">
                {ops.web?.url ? (
                  <div className="space-y-2">
                    <p className="flex items-start gap-2 text-sm">
                      <GlobeIcon className="mt-0.5 size-4 shrink-0 text-brand-dark" />
                      <span className="min-w-0 break-all">{ops.web.url}</span>
                    </p>
                    {ops.web.publishedAt && (
                      <p className="text-xs text-muted-foreground">
                        Updated {formatDistanceToNow(new Date(ops.web.publishedAt), { addSuffix: true })}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        className="h-9 rounded-full"
                        render={<a href={ops.web.url} target="_blank" rel="noreferrer" />}
                        nativeButton={false}
                      >
                        <ExternalLinkIcon />
                        Open site
                      </Button>
                      <Button
                        variant="outline"
                        className="h-9 rounded-full"
                        onClick={() => {
                          onOpenChange(false)
                          onOpenPublish()
                        }}
                      >
                        <RocketIcon />
                        Publish again
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">No live website yet. Publish from the Export menu when you&apos;re ready.</p>
                    <Button
                      variant="outline"
                      className="h-9 rounded-full"
                      onClick={() => {
                        onOpenChange(false)
                        onOpenPublish()
                      }}
                    >
                      <RocketIcon />
                      Open Publish
                    </Button>
                  </div>
                )}
              </div>
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">Customers</h3>
                {ops.usersSource === "supabase" && ops.users && (
                  <span className="text-xs text-muted-foreground">{ops.users.length} shown</span>
                )}
              </div>

              {ops.users && ops.users.length > 0 ? (
                <ul className="max-h-40 space-y-1.5 overflow-y-auto rounded-2xl border border-border/60 p-2">
                  {ops.users.map((user) => (
                    <li key={user.id} className="rounded-xl px-2.5 py-2 hover:bg-muted/50">
                      <p className="truncate text-sm font-medium">{user.email ?? "No email"}</p>
                      <p className="text-xs text-muted-foreground">
                        {user.createdAt
                          ? `Joined ${formatDistanceToNow(new Date(user.createdAt), { addSuffix: true })}`
                          : "Joined —"}
                        {user.lastSignInAt
                          ? ` · Last active ${formatDistanceToNow(new Date(user.lastSignInAt), { addSuffix: true })}`
                          : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={cn("rounded-2xl border border-border/60 px-3 py-3 text-sm leading-relaxed text-muted-foreground")}>
                  {ops.usersError ? ops.usersError : ops.usersHint}
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                {ops.supabase.authUsersUrl && (
                  <Button
                    variant="outline"
                    className="h-9 rounded-full"
                    render={<a href={ops.supabase.authUsersUrl} target="_blank" rel="noreferrer" />}
                    nativeButton={false}
                  >
                    <DatabaseIcon />
                    Supabase Auth
                  </Button>
                )}
                {ops.backend.dashboardUrl && (
                  <Button
                    variant="outline"
                    className="h-9 rounded-full"
                    render={<a href={ops.backend.dashboardUrl} target="_blank" rel="noreferrer" />}
                    nativeButton={false}
                  >
                    <CloudIcon />
                    CloudHike
                  </Button>
                )}
                {!ops.supabase.connected && (
                  <Button
                    variant="outline"
                    className="h-9 rounded-full"
                    onClick={() => {
                      onOpenChange(false)
                      onOpenPowers("supabase")
                    }}
                  >
                    Connect Supabase
                  </Button>
                )}
                {!ops.backend.hasAuth && (
                  <Button
                    variant="outline"
                    className="h-9 rounded-full"
                    onClick={() => {
                      onOpenChange(false)
                      onOpenBackend()
                    }}
                  >
                    Open Backend
                  </Button>
                )}
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-medium">Email customers</h3>
              {!ops.brevo.connected ? (
                <div className="space-y-2 rounded-2xl border border-border/60 px-3 py-3">
                  <p className="text-sm text-muted-foreground">
                    Connect Brevo to email everyone who signed up (verified sender is enough — no domain DNS required to start).
                  </p>
                  <Button
                    className="h-9 rounded-full"
                    onClick={() => {
                      onOpenChange(false)
                      onOpenPowers("brevo")
                    }}
                  >
                    <MailIcon />
                    Connect Brevo
                  </Button>
                </div>
              ) : (
                <div className="space-y-3 rounded-2xl border border-border/60 px-3 py-3">
                  <p className="text-xs text-muted-foreground">
                    From {ops.brevo.fromEmail ?? "your Brevo sender"} · {ops.broadcastRecipients} recipient
                    {ops.broadcastRecipients === 1 ? "" : "s"} with email
                  </p>
                  <Input
                    value={subject}
                    onChange={(event) => setSubject(event.target.value)}
                    placeholder="Subject"
                    className="h-10 rounded-full px-4"
                    maxLength={200}
                  />
                  <textarea
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    placeholder="Message to your customers…"
                    rows={4}
                    className="w-full resize-y rounded-2xl border border-border/60 bg-background px-3 py-2 text-sm outline-none focus-visible:border-brand"
                    maxLength={20_000}
                  />
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={confirmSend}
                      onChange={(event) => setConfirmSend(event.target.checked)}
                      className="accent-brand"
                    />
                    I confirm sending to {ops.broadcastRecipients} customer
                    {ops.broadcastRecipients === 1 ? "" : "s"}
                  </label>
                  {sendError && (
                    <p role="alert" className="text-xs text-destructive">
                      {sendError}
                    </p>
                  )}
                  {sendResult && (
                    <p role="status" className="text-xs text-emerald-700">
                      {sendResult}
                    </p>
                  )}
                  <Button
                    className="h-10 w-full rounded-full"
                    disabled={
                      sending ||
                      !confirmSend ||
                      !subject.trim() ||
                      !body.trim() ||
                      ops.broadcastRecipients < 1
                    }
                    onClick={() => void sendBroadcast()}
                  >
                    {sending ? <Loader2Icon className="animate-spin" /> : <MailIcon />}
                    {sending ? "Sending…" : "Send broadcast"}
                  </Button>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Included on {PLANS[ops.plan].name} so you keep talking to customers after the first build.
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-medium">In-app inbox</h3>
              <div className="space-y-3 rounded-2xl border border-border/60 px-3 py-3">
                {!ops.inboxEnabled ? (
                  <>
                    <p className="text-xs text-muted-foreground">
                      Off until you enable it. That adds the bell and inbox to this app. You can also tell the agent
                      “enable in-app notifications.”
                    </p>
                    {inboxError && (
                      <p role="alert" className="text-xs text-destructive">
                        {inboxError}
                      </p>
                    )}
                    {inboxResult && (
                      <p role="status" className="text-xs text-emerald-700">
                        {inboxResult}
                      </p>
                    )}
                    <Button
                      className="h-10 w-full rounded-full"
                      disabled={enablingInbox}
                      onClick={() => void enableInbox()}
                    >
                      {enablingInbox ? <Loader2Icon className="animate-spin" /> : <BellIcon />}
                      {enablingInbox ? "Enabling…" : "Enable in-app inbox"}
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="text-xs text-muted-foreground">
                      Shows in the app bell — works even if nobody allowed phone push yet. {ops.inboxCount} posted so
                      far.
                    </p>
                    <Input
                      value={inboxTitle}
                      onChange={(event) => setInboxTitle(event.target.value)}
                      placeholder="Title"
                      className="h-10 rounded-full px-4"
                      maxLength={120}
                    />
                    <textarea
                      value={inboxBody}
                      onChange={(event) => setInboxBody(event.target.value)}
                      placeholder="Message customers see in the app…"
                      rows={3}
                      className="w-full resize-y rounded-2xl border border-border/60 bg-background px-3 py-2 text-sm outline-none focus-visible:border-brand"
                      maxLength={2000}
                    />
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={confirmInbox}
                        onChange={(event) => setConfirmInbox(event.target.checked)}
                        className="accent-brand"
                      />
                      I confirm posting this in the app
                    </label>
                    {inboxError && (
                      <p role="alert" className="text-xs text-destructive">
                        {inboxError}
                      </p>
                    )}
                    {inboxResult && (
                      <p role="status" className="text-xs text-emerald-700">
                        {inboxResult}
                      </p>
                    )}
                    <Button
                      className="h-10 w-full rounded-full"
                      disabled={inboxSending || !confirmInbox || !inboxTitle.trim() || !inboxBody.trim()}
                      onClick={() => void sendInbox()}
                    >
                      {inboxSending ? <Loader2Icon className="animate-spin" /> : <BellIcon />}
                      {inboxSending ? "Posting…" : "Post in app"}
                    </Button>
                    {ops.inboxMessages.length > 0 && (
                      <div className="space-y-1.5 border-t border-border/50 pt-3">
                        <p className="text-xs font-medium text-muted-foreground">Recent in-app</p>
                        <ul className="max-h-28 space-y-1 overflow-y-auto">
                          {ops.inboxMessages.map((message) => (
                            <li key={message.id} className="rounded-xl px-2 py-1.5 text-xs">
                              <p className="truncate font-medium">{message.title}</p>
                              <p className="text-muted-foreground">
                                {formatDistanceToNow(new Date(message.createdAt), { addSuffix: true })}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-medium">Push customers</h3>
              <div className="space-y-3 rounded-2xl border border-border/60 px-3 py-3">
                <p className="text-xs text-muted-foreground">
                  {ops.pushDevices} device{ops.pushDevices === 1 ? "" : "s"} with notifications on. Needs a native
                  install (APK/IPA), Allow on the phone, then open the app once. Each send also posts to the in-app
                  inbox.
                </p>
                <Input
                  value={pushTitle}
                  onChange={(event) => setPushTitle(event.target.value)}
                  placeholder="Title"
                  className="h-10 rounded-full px-4"
                  maxLength={120}
                />
                <textarea
                  value={pushBody}
                  onChange={(event) => setPushBody(event.target.value)}
                  placeholder="Push message…"
                  rows={3}
                  className="w-full resize-y rounded-2xl border border-border/60 bg-background px-3 py-2 text-sm outline-none focus-visible:border-brand"
                  maxLength={2000}
                />
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={confirmPush}
                    onChange={(event) => setConfirmPush(event.target.checked)}
                    className="accent-brand"
                  />
                  I confirm sending to {ops.pushDevices} device
                  {ops.pushDevices === 1 ? "" : "s"}
                </label>
                {pushError && (
                  <p role="alert" className="text-xs text-destructive">
                    {pushError}
                  </p>
                )}
                {pushResult && (
                  <p role="status" className="text-xs text-emerald-700">
                    {pushResult}
                  </p>
                )}
                <Button
                  className="h-10 w-full rounded-full"
                  disabled={
                    pushing || !confirmPush || !pushTitle.trim() || !pushBody.trim() || ops.pushDevices < 1
                  }
                  onClick={() => void sendPush()}
                >
                  {pushing ? <Loader2Icon className="animate-spin" /> : <BellIcon />}
                  {pushing ? "Sending…" : "Send push"}
                </Button>
                {ops.pushCampaigns.length > 0 && (
                  <div className="space-y-1.5 border-t border-border/50 pt-3">
                    <p className="text-xs font-medium text-muted-foreground">Recent in Dreamera</p>
                    <ul className="max-h-28 space-y-1 overflow-y-auto">
                      {ops.pushCampaigns.map((campaign) => (
                        <li key={campaign.id} className="rounded-xl px-2 py-1.5 text-xs">
                          <p className="truncate font-medium">{campaign.title}</p>
                          <p className="text-muted-foreground">
                            {campaign.accepted}/{campaign.total} accepted
                            {campaign.failed ? ` · ${campaign.failed} failed` : ""}
                            {" · "}
                            {formatDistanceToNow(new Date(campaign.createdAt), { addSuffix: true })}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </section>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
