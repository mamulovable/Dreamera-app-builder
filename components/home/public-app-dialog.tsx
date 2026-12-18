"use client"

import * as React from "react"
import { Loader2Icon, RotateCcwIcon, RotateCwIcon, SparklesIcon, TriangleAlertIcon } from "lucide-react"

import { demoStorageId, type useProjectPreview } from "@/hooks/use-project-preview"
import type { ElementEdits } from "@/lib/preview-protocol"
import { resetPreviewStorage } from "@/lib/preview-storage"
import { isHtmlWebsite, isViteWebsite, isWebsitePlatform, type ProjectSummary } from "@/lib/projects"
import { ViteFrame, viteFiles } from "@/components/workspace/vite-frame"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { AppFrame } from "@/components/workspace/app-frame"
import { HtmlFrame, htmlFiles } from "@/components/workspace/html-frame"

const NO_EDITS: ElementEdits = {}

/** A public app, running for real, for a visitor to tap through before signing up. */
export function PublicAppDialog({
  project,
  state,
  open,
  onOpenChange,
  onBuildYourOwn,
}: {
  project: ProjectSummary
  state: ReturnType<typeof useProjectPreview>
  open: boolean
  onOpenChange: (open: boolean) => void
  onBuildYourOwn: () => void
}) {
  const [reloadSignal, setReloadSignal] = React.useState(0)
  const { preview, failed, retry } = state

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(92dvh,860px)] flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-3xl md:flex-row">
        <div className="min-h-0 flex-1 bg-linear-to-b from-brand/5 to-background p-4 sm:p-6">
          {/* The phone takes all the room there is, keeping its shape on any screen. */}
          <div className="flex size-full items-center justify-center [container-type:size]">
            <div className={isWebsitePlatform(project.platform) ? "relative aspect-[16/10] w-[min(100cqw,calc(100cqh*16/10))]" : "relative aspect-[9/19] w-[min(100cqw,calc(100cqh*9/19))]"}>
              <div
                aria-hidden
                className="absolute -inset-6 rounded-full bg-linear-to-br from-brand/25 via-brand-accent/20 to-brand/15 blur-3xl"
              />
              <div className={isWebsitePlatform(project.platform) ? "relative size-full overflow-hidden rounded-xl border border-neutral-300 bg-white shadow-[0_32px_64px_-24px_rgba(76,29,149,0.45)]" : "relative size-full overflow-hidden rounded-[2.75rem] border-[8px] border-neutral-900 bg-white shadow-[0_32px_64px_-24px_rgba(76,29,149,0.45)]"}>
                {preview && isHtmlWebsite(project.platform) ? (
                  <HtmlFrame {...htmlFiles(preview.project.files)} title={`${project.name}, running`} reloadSignal={reloadSignal} />
                ) : preview && isViteWebsite(project.platform) ? (
                  <ViteFrame files={viteFiles(preview.project.files)} title={`${project.name}, running`} reloadSignal={reloadSignal} />
                ) : preview ? (
                  <AppFrame
                    projectId={demoStorageId(project.id)}
                    project={preview.project}
                    theme={preview.theme}
                    route="/"
                    interactive
                    title={`${project.name}, running`}
                    syncing={false}
                    reloadSignal={reloadSignal}
                    edits={NO_EDITS}
                  />
                ) : failed ? (
                  <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                    <TriangleAlertIcon className="size-6 text-muted-foreground" />
                    <p className="text-sm font-medium">This app couldn't be loaded</p>
                    <Button variant="outline" className="rounded-full" onClick={retry}>
                      <RotateCwIcon />
                      Try again
                    </Button>
                  </div>
                ) : (
                  <p role="status" className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
                    <Loader2Icon className="size-4 animate-spin" />
                    Loading app…
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        <aside className="flex shrink-0 flex-col gap-3 border-t border-border/60 p-5 md:w-72 md:border-t-0 md:border-l md:p-6 md:pt-12">
          <div className="min-w-0 space-y-1 pr-8 md:pr-0">
            <DialogTitle className="truncate text-lg font-semibold tracking-tight">{project.name}</DialogTitle>
            <DialogDescription className="line-clamp-2 md:line-clamp-none">{project.description}</DialogDescription>
            <p className="text-xs text-muted-foreground">Made by {project.owner}</p>
          </div>

          <p className="hidden rounded-2xl bg-brand/10 px-3 py-2.5 text-xs leading-relaxed text-brand-dark md:block">
            This is the real app, running on sample data. Tap around: nothing you do here reaches anyone else.
          </p>

          <div className="flex gap-2 md:mt-auto md:flex-col">
            <Button
              className="h-10 flex-1 rounded-full bg-brand text-white shadow-md shadow-brand/30 hover:opacity-95 md:flex-none"
              onClick={onBuildYourOwn}
            >
              <SparklesIcon />
              Build your own
            </Button>
            <Button
              variant="outline"
              className="h-10 rounded-full"
              disabled={!preview}
              aria-label="Start over with the sample data"
              onClick={() => {
                resetPreviewStorage(demoStorageId(project.id))
                setReloadSignal((n) => n + 1)
              }}
            >
              <RotateCcwIcon />
              <span className="hidden md:inline">Start over</span>
            </Button>
          </div>
        </aside>
      </DialogContent>
    </Dialog>
  )
}
