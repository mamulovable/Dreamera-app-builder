"use client"

import * as React from "react"
import { CheckCircle2Icon, DownloadIcon, Loader2Icon, RotateCwIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { isHtmlWebsite, isViteWebsite, type ProjectPlatform } from "@/lib/projects"

type DownloadState = { step: "packaging" } | { step: "done"; fileName: string } | { step: "failed"; message: string }

const EXPO_SETUP = `npm install
npx expo start`

const VITE_SETUP = `npm install
npm run dev`

function fileNameFrom(response: Response) {
  return response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "appforge-project.zip"
}

export function DownloadDialog({
  projectId,
  open,
  onOpenChange,
  beforeExport,
  platform,
}: {
  projectId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Saves edits still on their way, so the download has them. */
  beforeExport: () => Promise<boolean>
  platform?: ProjectPlatform
}) {
  const vite = platform ? isViteWebsite(platform) : false
  const html = platform ? isHtmlWebsite(platform) : false
  const setup = vite ? VITE_SETUP : EXPO_SETUP
  const description = vite
    ? "The complete Vite + React + Tailwind project, ready to run on your computer."
    : html
      ? "The complete HTML website folder, ready to open or host."
      : "The complete Expo project, ready to run on your computer."
  const afterNote = vite
    ? "Then open the local URL Vite prints. The README has the details."
    : html
      ? "Open index.html in a browser, or upload the folder to any static host."
      : "Then scan the QR code with Expo Go. The README has the details."
  const [state, setState] = React.useState<DownloadState>({ step: "packaging" })

  const start = React.useCallback(async () => {
    setState({ step: "packaging" })
    if (!(await beforeExport())) {
      return setState({ step: "failed", message: "We couldn't save your latest edits, so we stopped the download. Please try again." })
    }
    const response = await fetch(`/api/projects/${projectId}/export`).catch(() => null)
    if (!response) {
      return setState({ step: "failed", message: "Couldn't reach the server. Check your connection and try again." })
    }
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      return setState({ step: "failed", message: body?.error ?? "We couldn't package your project. Please try again." })
    }
    const fileName = fileNameFrom(response)
    const url = URL.createObjectURL(await response.blob())
    const link = document.createElement("a")
    link.href = url
    link.download = fileName
    link.click()
    URL.revokeObjectURL(url)
    setState({ step: "done", fileName })
  }, [beforeExport, projectId])

  // Choosing "Download as ZIP" is the whole request, so this starts as soon as it opens.
  React.useEffect(() => {
    if (open) void start()
    // Only when it opens: `start` changes as the person edits, which isn't a new download.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 rounded-3xl p-6 sm:max-w-md">
        <DialogHeader className="flex-row items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-brand/15 to-brand-accent/15 text-brand">
            <DownloadIcon className="size-5" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <DialogTitle className="text-base font-semibold tracking-tight">Download as ZIP</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
        </DialogHeader>

        {state.step === "packaging" && (
          <p role="status" className="flex items-center gap-2 rounded-2xl bg-brand/10 px-3 py-2.5 text-sm font-medium text-brand-dark">
            <Loader2Icon className="size-4 shrink-0 animate-spin" />
            Packaging your project…
          </p>
        )}

        {state.step === "failed" && (
          <>
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {state.message}
            </p>
            <Button className="h-10 rounded-full" onClick={() => void start()}>
              <RotateCwIcon />
              Try again
            </Button>
          </>
        )}

        {state.step === "done" && (
          <>
            <p role="status" className="flex items-center gap-2 rounded-2xl bg-emerald-500/10 px-3 py-2.5 text-sm font-medium text-emerald-800">
              <CheckCircle2Icon className="size-4 shrink-0" />
              <span className="min-w-0 truncate">{state.fileName} is downloading.</span>
            </p>
            <div className="space-y-1.5">
              <p className="text-xs leading-relaxed text-muted-foreground">
                {html ? "Unzip it, then:" : "Unzip it, open a terminal in the folder, and run:"}
              </p>
              {!html && (
                <pre className="overflow-x-auto rounded-2xl bg-muted px-3 py-2.5 font-mono text-xs leading-relaxed">{setup}</pre>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">{afterNote}</p>
            </div>
            <Button variant="outline" className="h-10 rounded-full" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
