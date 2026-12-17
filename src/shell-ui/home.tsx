// Calm Home page: waiting prompt, saved checkpoints, first-run daemon onboarding, and configured host health + resources

import { useEffect, useState } from "react"
import {
  ActivityIcon,
  CheckIcon,
  CopyIcon,
  CpuIcon,
  DownloadIcon,
  HardDriveIcon,
  RefreshCwIcon,
  ServerIcon,
  Trash2Icon,
} from "lucide-react"
import { Badge, Button, cn, Tooltip, TooltipContent, TooltipTrigger } from "babavoss/ui"
import { useShell } from "./context.tsx"

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatUptime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const days = Math.floor(totalSec / 86_400)
  const hours = Math.floor((totalSec % 86_400) / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60

  if (days > 0) {
    return `${days}d ${hours}h`
  }
  if (hours > 0) {
    return `${hours}h ${mins}m`
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, "0")}s`
  }

  return `${secs}s`
}

export function HomePage() {
  const {
    bootstrap,
    route,
    skills,
    pages,
    status,
    openSkillPage,
    refreshStatus,
    installHostService,
    removeHostService,
    restartHost,
  } = useShell()
  const [copiedProject, setCopiedProject] = useState(false)
  const [copiedCmd, setCopiedCmd] = useState(false)
  const [stayTemporary, setStayTemporary] = useState(false)
  const [busyAction, setBusyAction] = useState<"install" | "remove" | "restart" | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const closedSaved = pages.filter((p) => p.runtime === "closed" && p.hasSave)
  const isHomeVisible = route === "/"
  const isConfigured = Boolean(status && (status.mode === "service" || status.service.installed))

  useEffect(() => {
    if (!copiedProject) {
      return
    }
    const timer = setTimeout(() => setCopiedProject(false), 1500)

    return () => clearTimeout(timer)
  }, [copiedProject])

  useEffect(() => {
    if (!copiedCmd) {
      return
    }
    const timer = setTimeout(() => setCopiedCmd(false), 1500)

    return () => clearTimeout(timer)
  }, [copiedCmd])

  // Quietly poll host health + resources only while Home is visible
  useEffect(() => {
    if (!isHomeVisible) {
      return
    }
    void refreshStatus()
    const timer = setInterval(() => {
      void refreshStatus()
    }, 3_000)

    return () => clearInterval(timer)
  }, [isHomeVisible, refreshStatus])

  const handleInstall = async () => {
    setBusyAction("install")
    setActionError(null)
    try {
      await installHostService()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction(null)
    }
  }

  const handleRemove = async () => {
    setBusyAction("remove")
    setActionError(null)
    try {
      await removeHostService()
      setConfirmRemove(false)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction(null)
    }
  }

  const handleRestart = async () => {
    setBusyAction("restart")
    setActionError(null)
    try {
      await restartHost()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
      setBusyAction(null)
    }
  }

  return (
    <section aria-label="Home" className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-4 py-4 text-body">
      <h1 className="sr-only">babavoss</h1>

      <div className="my-auto flex w-full max-w-md flex-col items-center gap-5">
        <div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <p className="text-meta text-muted-foreground">
            {skills.length === 0
              ? "No babas discovered yet in this workspace."
              : "Pick a baba on the rail, or ask the agent to open one."}
          </p>
          {closedSaved.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1.5">
              {closedSaved.slice(0, 6).map((p) => (
                <Button
                  key={p.pageId}
                  size="xs"
                  variant="outline"
                  onClick={() => void openSkillPage(p.skill, { pageId: p.pageId })}
                >
                  <span>{p.skill}</span>
                  <span className="font-mono text-badge text-muted-foreground">{p.pageId}</span>
                </Button>
              ))}
            </div>
          )}
        </div>

        {/* Host onboarding (ephemeral fallback) OR configured daemon health & resources */}
        {status && !isConfigured && stayTemporary && (
          <div className="flex items-center gap-2 rounded-full border border-border/80 bg-card/60 px-3 py-1.5 text-meta text-muted-foreground">
            <span className="size-1.5 rounded-full bg-warning" aria-hidden />
            <span>Temporary session server</span>
            <span className="text-border">·</span>
            <button
              type="button"
              className="cursor-pointer font-medium text-foreground/80 hover:text-foreground"
              onClick={() => setStayTemporary(false)}
            >
              Set up auto-start
            </button>
          </div>
        )}

        {status && !isConfigured && !stayTemporary && (
          <div
            data-slot="host-onboarding-card"
            className="flex w-full flex-col gap-3.5 rounded-xl border border-border bg-card/80 p-4 text-left shadow-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                  <ServerIcon className="size-3.5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-body font-medium text-foreground">Run babavoss as a host daemon</span>
                    <Badge variant="outline" className="text-badge font-normal text-muted-foreground">
                      Temporary
                    </Badge>
                  </div>
                  <p className="text-meta text-muted-foreground">
                    Running as a session server — agents never install background services without your approval.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/70 px-3 py-2 text-meta">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  {status.service.supported
                    ? `Auto-start at login (${status.service.manager})`
                    : "Manual server mode"}
                </span>
                <span className="font-mono text-badge text-muted-foreground tabular-nums">
                  127.0.0.1:{status.port}
                </span>
              </div>
              {status.service.unitFile && (
                <div className="truncate font-mono text-badge text-muted-foreground" title={status.service.unitFile}>
                  {status.service.unitFile}
                </div>
              )}
              <div className="mt-1 flex items-center justify-between gap-2 rounded-md bg-muted/60 px-2 py-1 font-mono text-badge text-foreground/90">
                <span className="truncate">{status.service.installCommand}</span>
                <button
                  type="button"
                  aria-label="Copy install command"
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                  onClick={() =>
                    void navigator.clipboard
                      ?.writeText(status.service.installCommand)
                      .then(() => setCopiedCmd(true))
                  }
                >
                  {copiedCmd ? <CheckIcon className="size-3 text-success" /> : <CopyIcon className="size-3" />}
                  <span>{copiedCmd ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>

            {actionError && (
              <p className="rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-meta text-destructive">
                {actionError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {status.service.supported && (
                  <Button
                    size="sm"
                    disabled={busyAction !== null}
                    onClick={() => void handleInstall()}
                  >
                    <DownloadIcon className="size-3.5" aria-hidden />
                    <span>{busyAction === "install" ? "Installing…" : "Install auto-start daemon"}</span>
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-muted-foreground"
                  disabled={busyAction !== null}
                  onClick={() => setStayTemporary(true)}
                >
                  Stay temporary
                </Button>
              </div>
              <Button
                size="xs"
                variant="outline"
                disabled={busyAction !== null}
                onClick={() => void handleRestart()}
              >
                <RefreshCwIcon className={cn("size-3", busyAction === "restart" && "animate-spin")} aria-hidden />
                <span>Restart</span>
              </Button>
            </div>
          </div>
        )}

        {status && isConfigured && (
          <div
            data-slot="host-health-card"
            className="flex w-full flex-col gap-3 rounded-xl border border-border bg-card/80 p-4 text-left shadow-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    status.health.status === "healthy" ? "bg-success" : "bg-warning",
                  )}
                  aria-hidden
                />
                <span className="truncate text-body font-medium text-foreground">Host daemon</span>
                <Badge variant="secondary" className="text-badge font-normal">
                  {status.mode === "service"
                    ? `${status.service.manager} · active`
                    : `${status.service.manager} · configured`}
                </Badge>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={busyAction !== null}
                  onClick={() => void handleRestart()}
                >
                  <RefreshCwIcon className={cn("size-3", busyAction === "restart" && "animate-spin")} aria-hidden />
                  <span>{busyAction === "restart" ? "Restarting…" : "Restart"}</span>
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="flex flex-col gap-0.5 rounded-lg border border-border/60 bg-background/70 px-2.5 py-2">
                <span className="inline-flex items-center gap-1 text-badge text-muted-foreground">
                  <HardDriveIcon className="size-3" aria-hidden />
                  Memory
                </span>
                <span className="font-mono text-meta font-medium text-foreground tabular-nums">
                  {formatBytes(status.health.rssBytes)}
                </span>
                <span className="font-mono text-badge text-muted-foreground tabular-nums">
                  heap {formatBytes(status.health.heapUsedBytes)}
                </span>
              </div>

              <div className="flex flex-col gap-0.5 rounded-lg border border-border/60 bg-background/70 px-2.5 py-2">
                <span className="inline-flex items-center gap-1 text-badge text-muted-foreground">
                  <CpuIcon className="size-3" aria-hidden />
                  CPU
                </span>
                <span className="font-mono text-meta font-medium text-foreground tabular-nums">
                  {status.health.cpuPercent.toFixed(1)}%
                </span>
                <span className="font-mono text-badge text-muted-foreground tabular-nums">
                  pid {status.pid}
                </span>
              </div>

              <div className="flex flex-col gap-0.5 rounded-lg border border-border/60 bg-background/70 px-2.5 py-2">
                <span className="inline-flex items-center gap-1 text-badge text-muted-foreground">
                  <ActivityIcon className="size-3" aria-hidden />
                  Uptime
                </span>
                <span className="font-mono text-meta font-medium text-foreground tabular-nums">
                  {formatUptime(status.uptimeMs)}
                </span>
                <span className="font-mono text-badge text-muted-foreground tabular-nums">
                  {status.health.sseClients} live
                </span>
              </div>

              <div className="flex flex-col gap-0.5 rounded-lg border border-border/60 bg-background/70 px-2.5 py-2">
                <span className="inline-flex items-center gap-1 text-badge text-muted-foreground">
                  <ServerIcon className="size-3" aria-hidden />
                  Pages
                </span>
                <span className="font-mono text-meta font-medium text-foreground tabular-nums">
                  {status.health.openPages} open
                </span>
                <span className="font-mono text-badge text-muted-foreground tabular-nums">
                  {status.health.browserPages} tab · {status.health.headlessPages} hl
                </span>
              </div>
            </div>

            {actionError && (
              <p className="rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-meta text-destructive">
                {actionError}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-0.5 text-badge text-muted-foreground">
              <span className="truncate font-mono" title={status.service.unitFile ?? status.home}>
                {status.service.unitFile ?? status.home}
              </span>
              {status.service.installed && (
                confirmRemove ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="xs"
                      variant="destructive"
                      disabled={busyAction !== null}
                      onClick={() => void handleRemove()}
                    >
                      {busyAction === "remove" ? "Removing…" : "Confirm remove"}
                    </Button>
                    <Button size="xs" variant="ghost" onClick={() => setConfirmRemove(false)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-muted-foreground transition-colors hover:text-destructive"
                    onClick={() => setConfirmRemove(true)}
                  >
                    <Trash2Icon className="size-3" aria-hidden />
                    <span>Uninstall service</span>
                  </button>
                )
              )}
            </div>
          </div>
        )}
      </div>

      <footer className="flex w-full flex-wrap justify-center gap-x-3 px-2 pt-2 text-meta text-muted-foreground">
        <span className="truncate">babavoss {bootstrap.version}</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="cursor-pointer rounded-sm font-medium whitespace-nowrap text-foreground/75 transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
              onClick={() => void navigator.clipboard?.writeText(bootstrap.projectDir).then(() => setCopiedProject(true))}
            >
              {copiedProject ? "Copied" : bootstrap.projectName}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{bootstrap.projectDir} · click to copy</TooltipContent>
        </Tooltip>
        <span className="font-mono tabular-nums">:{bootstrap.port}</span>
        {status && (
          <span className="font-mono text-muted-foreground/80">
            {status.headlessBackend}
          </span>
        )}
      </footer>
    </section>
  )
}
