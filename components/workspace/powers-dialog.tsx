"use client"

import * as React from "react"
import {
  CheckCircle2Icon,
  DatabaseIcon,
  ExternalLinkIcon,
  Loader2Icon,
  MailIcon,
  PlugZapIcon,
  CreditCardIcon,
  TriangleAlertIcon,
} from "lucide-react"

import { POWER_CATALOG } from "@/lib/powers/catalog"
import {
  isPowerConnected,
  type PowerConnectResult,
  type PowerId,
  type PowerStatus,
} from "@/lib/powers/protocol"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const RESULT_MESSAGES: Partial<Record<PowerConnectResult, string>> = {
  denied: "You cancelled on Supabase, so nothing was connected.",
  error: "We couldn't finish connecting that Power. Please try again.",
  needs_project: "Supabase is signed in. Pick which project this app should use.",
  connected: "Supabase Power is connected.",
}

const CATEGORY_ICON = {
  database: DatabaseIcon,
  email: MailIcon,
  payments: CreditCardIcon,
} as const

const SUPABASE_REGIONS = [
  { value: "eu-central-1", label: "Frankfurt (eu-central-1)" },
  { value: "eu-west-1", label: "Ireland (eu-west-1)" },
  { value: "eu-west-2", label: "London (eu-west-2)" },
  { value: "eu-north-1", label: "Stockholm (eu-north-1)" },
  { value: "us-east-1", label: "N. Virginia (us-east-1)" },
  { value: "us-west-1", label: "N. California (us-west-1)" },
  { value: "ap-southeast-1", label: "Singapore (ap-southeast-1)" },
  { value: "ap-northeast-1", label: "Tokyo (ap-northeast-1)" },
] as const

export function PowersDialog({
  projectId,
  open,
  onOpenChange,
  focusPowerId,
  connectResult,
  secretRequest,
}: {
  projectId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  focusPowerId?: PowerId | null
  connectResult?: PowerConnectResult | null
  /** Prefill Supabase API-secret form (from the agent). */
  secretRequest?: { name: string; label: string } | null
}) {
  const [powers, setPowers] = React.useState<PowerStatus[]>([])
  const [loading, setLoading] = React.useState(false)
  const [selected, setSelected] = React.useState<PowerId | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    const response = await fetch(`/api/projects/${projectId}/powers`, { cache: "no-store" }).catch(() => null)
    const body = await response?.json().catch(() => null)
    setLoading(false)
    if (!response?.ok) {
      setError(body?.error ?? "Couldn't load Powers.")
      return
    }
    setPowers(Array.isArray(body?.powers) ? body.powers : [])
  }, [projectId])

  React.useEffect(() => {
    if (!open) return
    void load()
  }, [open, load])

  React.useEffect(() => {
    if (!open) return
    if (focusPowerId) setSelected(focusPowerId)
    if (secretRequest) setSelected("supabase")
    if (connectResult) setNotice(RESULT_MESSAGES[connectResult] ?? null)
  }, [open, focusPowerId, connectResult, secretRequest])

  const active = selected ? powers.find((power) => power.id === selected) ?? null : null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90dvh,44rem)] flex-col gap-5 overflow-hidden rounded-3xl p-6 sm:max-w-lg">
        <DialogHeader className="shrink-0 flex-row items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-brand/15 to-brand-accent/15 text-brand">
            <PlugZapIcon className="size-5" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <DialogTitle className="text-base font-semibold tracking-tight">Powers</DialogTitle>
            <DialogDescription>
              Connect Supabase, Brevo, Resend, and Paystack. Third-party API secrets live in Supabase — not Dreamera Keys.
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]">
          {notice && (
            <p className="rounded-2xl bg-brand/10 px-3 py-2 text-xs text-brand-dark" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="rounded-2xl bg-destructive/10 px-3 py-2 text-xs text-destructive" role="alert">
              {error}
            </p>
          )}

          {loading && powers.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" />
              Loading Powers…
            </div>
          ) : selected && active ? (
            <PowerDetail
              projectId={projectId}
              power={active}
              secretRequest={secretRequest}
              onBack={() => {
                setSelected(null)
                setNotice(null)
                setError(null)
              }}
              onChanged={async () => {
                await load()
              }}
              onError={setError}
              onNotice={setNotice}
            />
          ) : (
            <ul className="grid gap-2">
              {powers.map((power) => {
                const Icon = CATEGORY_ICON[power.category]
                const connected = isPowerConnected(power)
                return (
                  <li key={power.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 rounded-2xl border border-border/60 px-3 py-3 text-left transition-colors hover:bg-muted/40"
                      onClick={() => {
                        setSelected(power.id)
                        setError(null)
                        setNotice(null)
                      }}
                    >
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-muted-foreground">
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{power.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {connected ? power.summary || "Connected" : power.description}
                        </span>
                      </span>
                      <StatusChip power={power} />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function StatusChip({ power }: { power: PowerStatus }) {
  if (power.state === "connected") {
    return <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-800">Connected</span>
  }
  if (power.state === "needs_project") {
    return <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-800">Pick project</span>
  }
  if (power.state === "error") {
    return <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">Error</span>
  }
  return <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Not connected</span>
}

function PowerDetail({
  projectId,
  power,
  secretRequest,
  onBack,
  onChanged,
  onError,
  onNotice,
}: {
  projectId: string
  power: PowerStatus
  secretRequest?: { name: string; label: string } | null
  onBack: () => void
  onChanged: () => Promise<void>
  onError: (message: string | null) => void
  onNotice: (message: string | null) => void
}) {
  const def = POWER_CATALOG[power.id]
  const Icon = CATEGORY_ICON[power.category]
  const connected = isPowerConnected(power)

  return (
    <div className="space-y-4">
      <button type="button" className="text-xs font-medium text-muted-foreground hover:text-foreground" onClick={onBack}>
        ← All Powers
      </button>

      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-muted-foreground">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{power.name}</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{power.description}</p>
        </div>
      </div>

      {power.error && (
        <p className="flex items-start gap-2 rounded-2xl bg-amber-500/10 px-3 py-2 text-xs text-amber-900" role="alert">
          <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
          {power.error}
        </p>
      )}

      {power.id === "supabase" ? (
        <SupabaseConnect
          projectId={projectId}
          power={power}
          secretRequest={secretRequest}
          onChanged={onChanged}
          onError={onError}
          onNotice={onNotice}
        />
      ) : (
        <DreameraMcpConnect
          projectId={projectId}
          power={power}
          onChanged={onChanged}
          onError={onError}
          onNotice={onNotice}
        />
      )}

      {connected && (
        <div className="flex flex-wrap items-center gap-2">
          {power.dashboardUrl && (
            <Button
              variant="outline"
              className="rounded-full"
              render={<a href={power.dashboardUrl} target="_blank" rel="noreferrer" />}
              nativeButton={false}
            >
              Open dashboard
              <ExternalLinkIcon className="size-3.5" />
            </Button>
          )}
          <DisconnectButton projectId={projectId} powerId={power.id} onChanged={onChanged} onError={onError} />
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {power.connectKind === "supabase_mcp"
          ? "Uses Supabase's MCP consent UI. Dreamera stores the grant and never asks you to paste service-role keys."
          : "Dreamera's MCP connect UI for this provider. Credentials stay encrypted on Dreamera and never ship in the app."}{" "}
        <a href={def.docsUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-dark hover:underline">
          Docs
        </a>
      </p>
    </div>
  )
}

function DisconnectButton({
  projectId,
  powerId,
  onChanged,
  onError,
}: {
  projectId: string
  powerId: PowerId
  onChanged: () => Promise<void>
  onError: (message: string | null) => void
}) {
  const [pending, setPending] = React.useState(false)
  const [confirming, setConfirming] = React.useState(false)

  async function disconnect() {
    setPending(true)
    onError(null)
    const response = await fetch(`/api/projects/${projectId}/powers`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ powerId }),
    }).catch(() => null)
    const body = await response?.json().catch(() => null)
    setPending(false)
    if (!response?.ok) {
      onError(body?.error ?? "Couldn't disconnect that Power.")
      return
    }
    setConfirming(false)
    await onChanged()
  }

  if (confirming) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" className="rounded-full" disabled={pending} onClick={() => setConfirming(false)}>
          Keep connected
        </Button>
        <Button variant="destructive" className="rounded-full" disabled={pending} onClick={disconnect}>
          {pending && <Loader2Icon className="size-3.5 animate-spin" />}
          Disconnect
        </Button>
      </div>
    )
  }

  return (
    <Button variant="ghost" className="rounded-full text-muted-foreground" onClick={() => setConfirming(true)}>
      Disconnect
    </Button>
  )
}

function SupabaseConnect({
  projectId,
  power,
  secretRequest,
  onChanged,
  onError,
  onNotice,
}: {
  projectId: string
  power: PowerStatus
  secretRequest?: { name: string; label: string } | null
  onChanged: () => Promise<void>
  onError: (message: string | null) => void
  onNotice: (message: string | null) => void
}) {
  const [projects, setProjects] = React.useState<{ id: string; name: string; ref: string; region: string | null }[]>([])
  const [organizations, setOrganizations] = React.useState<{ id: string; slug: string; name: string }[]>([])
  const [loadingProjects, setLoadingProjects] = React.useState(false)
  const [binding, setBinding] = React.useState(false)
  const [creating, setCreating] = React.useState(false)
  const [showCreate, setShowCreate] = React.useState(false)
  const [newName, setNewName] = React.useState("")
  const [orgSlug, setOrgSlug] = React.useState("")
  const [region, setRegion] = React.useState("eu-central-1")
  const [secrets, setSecrets] = React.useState<{ name: string; updatedAt?: string | null }[]>([])
  const [loadingSecrets, setLoadingSecrets] = React.useState(false)
  const [secretName, setSecretName] = React.useState("")
  const [secretLabel, setSecretLabel] = React.useState("")
  const [secretValue, setSecretValue] = React.useState("")
  const [savingSecret, setSavingSecret] = React.useState(false)

  const needsProject = power.state === "needs_project" || (power.state === "connected" && !power.publicConfig?.projectRef)

  const loadSecrets = React.useCallback(async () => {
    if (power.state !== "connected") return
    setLoadingSecrets(true)
    const response = await fetch(`/api/projects/${projectId}/powers/supabase/secrets`, { cache: "no-store" }).catch(() => null)
    const body = await response?.json().catch(() => null)
    setLoadingSecrets(false)
    if (!response?.ok) {
      onError(body?.error ?? "Couldn't load Supabase API secrets.")
      return
    }
    setSecrets(Array.isArray(body?.secrets) ? body.secrets : [])
  }, [power.state, projectId, onError])

  const loadRemoteProjects = React.useCallback(async () => {
    setLoadingProjects(true)
    const response = await fetch(`/api/projects/${projectId}/powers/supabase/connect`, {
      method: "PUT",
      cache: "no-store",
    }).catch(() => null)
    const body = await response?.json().catch(() => null)
    setLoadingProjects(false)
    if (!response?.ok) {
      onError(body?.error ?? "Couldn't list Supabase projects.")
      return
    }
    setProjects(Array.isArray(body?.projects) ? body.projects : [])
    const orgs = Array.isArray(body?.organizations) ? body.organizations : []
    setOrganizations(orgs)
    if (orgs.length > 0) {
      setOrgSlug((current) => current || orgs[0].slug)
    }
  }, [projectId, onError])

  React.useEffect(() => {
    if (power.state !== "connected") return
    void loadSecrets()
  }, [power.state, loadSecrets])

  React.useEffect(() => {
    if (!secretRequest) return
    setSecretName(secretRequest.name)
    setSecretLabel(secretRequest.label)
    setSecretValue("")
  }, [secretRequest])

  React.useEffect(() => {
    if (!needsProject && power.state !== "connected") return
    if (power.state !== "needs_project") return
    void loadRemoteProjects()
  }, [needsProject, power.state, loadRemoteProjects])

  async function bind(projectRef: string) {
    setBinding(true)
    onError(null)
    const response = await fetch(`/api/projects/${projectId}/powers/supabase/connect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectRef }),
    }).catch(() => null)
    const body = await response?.json().catch(() => null)
    setBinding(false)
    if (!response?.ok) {
      onError(body?.error ?? "Couldn't bind that Supabase project.")
      return
    }
    onNotice("Supabase Power is connected.")
    await onChanged()
  }

  async function createProject(event: React.FormEvent) {
    event.preventDefault()
    setCreating(true)
    onError(null)
    onNotice("Creating your Supabase project… this can take a short while.")
    const response = await fetch(`/api/projects/${projectId}/powers/supabase/connect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "create",
        name: newName,
        organizationSlug: orgSlug,
        region,
      }),
    }).catch(() => null)
    const body = await response?.json().catch(() => null)
    setCreating(false)
    if (!response?.ok) {
      onError(body?.error ?? "Couldn't create that Supabase project.")
      onNotice(null)
      await loadRemoteProjects()
      return
    }
    setShowCreate(false)
    setNewName("")
    onNotice("Supabase project created and connected.")
    await onChanged()
  }

  if (power.state === "connected" && power.publicConfig?.projectUrl) {
    async function saveSecret(event: React.FormEvent) {
      event.preventDefault()
      setSavingSecret(true)
      onError(null)
      const response = await fetch(`/api/projects/${projectId}/powers/supabase/secrets`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: secretName, value: secretValue }),
      }).catch(() => null)
      const body = await response?.json().catch(() => null)
      setSavingSecret(false)
      if (!response?.ok) {
        onError(body?.error ?? "Couldn't save that secret in Supabase.")
        return
      }
      setSecretValue("")
      onNotice(`Saved ${body?.secret?.name ?? secretName} in Supabase. The value is never shown again.`)
      await loadSecrets()
      await onChanged()
    }

    async function removeSecret(name: string) {
      if (!window.confirm(`Remove ${name} from Supabase? Apps that use it will stop until you add it again.`)) return
      setSavingSecret(true)
      onError(null)
      const response = await fetch(`/api/projects/${projectId}/powers/supabase/secrets`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      }).catch(() => null)
      const body = await response?.json().catch(() => null)
      setSavingSecret(false)
      if (!response?.ok) {
        onError(body?.error ?? "Couldn't remove that secret.")
        return
      }
      await loadSecrets()
    }

    return (
      <div className="space-y-4">
        <div className={cn("rounded-2xl border border-border/60 p-4", "bg-emerald-500/5")}>
          <div className="flex items-center gap-2 text-sm font-medium text-emerald-800">
            <CheckCircle2Icon className="size-4" />
            Connected to {power.summary || "Supabase"}
          </div>
          <p className="mt-1 text-xs text-muted-foreground break-all">{power.publicConfig.projectUrl}</p>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Third-party API keys (weather, maps, OpenRouter, …) are stored as Supabase secrets and called through the
            dreamera-external Edge Function — not Dreamera Keys.
          </p>
        </div>

        <form className="space-y-3 rounded-2xl border border-border/60 p-4" onSubmit={saveSecret}>
          <h4 className="text-sm font-semibold">API secrets</h4>
          {secretLabel ? <p className="text-xs text-muted-foreground">Adding: {secretLabel}</p> : null}
          <div className="space-y-1.5">
            <Label htmlFor="supabase-secret-name">Name</Label>
            <Input
              id="supabase-secret-name"
              value={secretName}
              onChange={(event) => setSecretName(event.target.value.toUpperCase())}
              placeholder="OPENWEATHER_API_KEY"
              required
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="supabase-secret-value">Value</Label>
            <Input
              id="supabase-secret-value"
              type="password"
              value={secretValue}
              onChange={(event) => setSecretValue(event.target.value)}
              placeholder="Paste the key"
              required
              autoComplete="off"
            />
          </div>
          <Button type="submit" className="w-full rounded-full" disabled={savingSecret}>
            {savingSecret && <Loader2Icon className="size-3.5 animate-spin" />}
            Save in Supabase
          </Button>
        </form>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Stored</h4>
            {loadingSecrets && <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />}
          </div>
          {secrets.length === 0 ? (
            <p className="text-xs text-muted-foreground">No third-party secrets yet.</p>
          ) : (
            <ul className="grid gap-1.5">
              {secrets.map((secret) => (
                <li key={secret.name} className="flex items-center justify-between gap-2 rounded-xl border border-border/50 px-3 py-2">
                  <span className="truncate text-xs font-medium">{secret.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-7 rounded-full px-2 text-xs text-muted-foreground"
                    disabled={savingSecret}
                    onClick={() => void removeSecret(secret.name)}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    )
  }

  if (power.state === "needs_project") {
    return (
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs text-muted-foreground">Choose which Supabase project this app should use.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0 rounded-full"
            disabled={creating || binding || loadingProjects}
            onClick={() => setShowCreate((open) => !open)}
          >
            {showCreate ? "Cancel" : "New project"}
          </Button>
        </div>

        {showCreate ? (
          <form className="space-y-3 rounded-2xl border border-border/60 p-3" onSubmit={(event) => void createProject(event)}>
            <div className="space-y-1.5">
              <Label htmlFor="supabase-new-name">Project name</Label>
              <Input
                id="supabase-new-name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="My Dreamera app"
                required
                disabled={creating}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="supabase-org">Organization</Label>
              {organizations.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No organizations found on this Supabase account. Create one in Supabase, then refresh.
                </p>
              ) : (
                <select
                  id="supabase-org"
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  value={orgSlug}
                  onChange={(event) => setOrgSlug(event.target.value)}
                  disabled={creating}
                  required
                >
                  {organizations.map((org) => (
                    <option key={org.slug} value={org.slug}>
                      {org.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="supabase-region">Region</Label>
              <select
                id="supabase-region"
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                value={region}
                onChange={(event) => setRegion(event.target.value)}
                disabled={creating}
              >
                {SUPABASE_REGIONS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="submit"
              className="w-full rounded-full"
              disabled={creating || !newName.trim() || !orgSlug}
            >
              {creating ? (
                <>
                  <Loader2Icon className="size-4 animate-spin" />
                  Creating…
                </>
              ) : (
                "Create & connect"
              )}
            </Button>
            <p className="text-[11px] text-muted-foreground">
              Creates a free Supabase project on your account, then connects it to this app.
            </p>
          </form>
        ) : null}

        {loadingProjects ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" />
            Loading projects…
          </div>
        ) : projects.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No projects yet. Create one above, or refresh after making one in Supabase.
          </p>
        ) : (
          <ul className="grid max-h-[min(48dvh,22rem)] gap-2 overflow-y-auto overscroll-contain pr-1 [-webkit-overflow-scrolling:touch]">
            {projects.map((item) => (
              <li key={item.ref}>
                <button
                  type="button"
                  disabled={binding || creating}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border/60 px-3 py-2.5 text-left hover:bg-muted/40 disabled:opacity-60"
                  onClick={() => void bind(item.ref)}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{item.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {item.ref}
                      {item.region ? ` · ${item.region}` : ""}
                    </span>
                  </span>
                  {binding ? <Loader2Icon className="size-4 animate-spin" /> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  return (
    <Button
      className="w-full rounded-full"
      onClick={() => {
        window.location.assign(`/api/projects/${projectId}/powers/supabase/connect`)
      }}
    >
      Connect with Supabase MCP
    </Button>
  )
}

function DreameraMcpConnect({
  projectId,
  power,
  onChanged,
  onError,
  onNotice,
}: {
  projectId: string
  power: PowerStatus
  onChanged: () => Promise<void>
  onError: (message: string | null) => void
  onNotice: (message: string | null) => void
}) {
  const def = POWER_CATALOG[power.id]
  const [pending, setPending] = React.useState(false)
  const [values, setValues] = React.useState<Record<string, string>>({})

  React.useEffect(() => {
    const next: Record<string, string> = {}
    for (const field of def.fields ?? []) {
      if (!field.secret && power.publicConfig?.[field.key === "fromEmail" ? "fromEmail" : field.key === "publicKey" ? "publicKey" : field.key]) {
        next[field.key] =
          power.publicConfig[
            field.key === "fromEmail" ? "fromEmail" : field.key === "publicKey" ? "publicKey" : field.key
          ] ?? ""
      } else {
        next[field.key] = ""
      }
    }
    setValues(next)
  }, [def.fields, power.id, power.publicConfig, power.state])

  if (isPowerConnected(power)) {
    return (
      <div className="rounded-2xl border border-border/60 bg-emerald-500/5 p-4">
        <div className="flex items-center gap-2 text-sm font-medium text-emerald-800">
          <CheckCircle2Icon className="size-4" />
          Connected
        </div>
        {power.summary && <p className="mt-1 text-xs text-muted-foreground">{power.summary}</p>}
      </div>
    )
  }

  async function connect(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    onError(null)
    const response = await fetch(`/api/projects/${projectId}/powers/${power.id}/connect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(values),
    }).catch(() => null)
    const body = await response?.json().catch(() => null)
    setPending(false)
    if (!response?.ok) {
      onError(body?.error ?? "Couldn't connect that Power.")
      return
    }
    onNotice(`${power.name} Power is connected.`)
    await onChanged()
  }

  return (
    <form className="space-y-3 rounded-2xl border border-border/60 p-4" onSubmit={connect}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Dreamera MCP connect</h4>
        <span className="rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-medium text-brand-dark">Secure</span>
      </div>
      <p className="text-xs text-muted-foreground">
        This provider doesn't ship a public MCP consent UI yet, so Dreamera hosts the connect step. Values are encrypted and
        never shown again.
      </p>
      {(def.fields ?? []).map((field) => (
        <div key={field.key} className="space-y-1.5">
          <Label htmlFor={`power-${power.id}-${field.key}`}>{field.label}</Label>
          <Input
            id={`power-${power.id}-${field.key}`}
            type={field.secret ? "password" : "text"}
            autoComplete="off"
            placeholder={field.placeholder}
            value={values[field.key] ?? ""}
            onChange={(event) => setValues((prev) => ({ ...prev, [field.key]: event.target.value }))}
            required
          />
          {field.hint && <p className="text-[11px] text-muted-foreground">{field.hint}</p>}
        </div>
      ))}
      <Button type="submit" className="w-full rounded-full" disabled={pending}>
        {pending && <Loader2Icon className="size-3.5 animate-spin" />}
        Connect {power.shortName}
      </Button>
    </form>
  )
}
