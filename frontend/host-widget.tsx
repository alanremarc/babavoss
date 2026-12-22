// Compact header Host status widget expanding into a Popover for health metrics, restart, and auto-start daemon setup

import { useEffect, useState } from "react"
import { CheckIcon, CopyIcon, DownloadIcon, RefreshCwIcon, Trash2Icon } from "lucide-react"
import { Button, cn, Popover, PopoverContent, PopoverTrigger } from "babavoss/ui"
import { useStudio } from "./context.tsx"
import { RING } from "./skills/parts.tsx"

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

export function HostStatusWidget({
  variant = "pill",
  popoverSide = "bottom",
}: {
  readonly variant?: "pill" | "rail"
  readonly popoverSide?: "top" | "right" | "bottom" | "left"
} = {}) {
  const {
    bootstrap,
    status,
    refreshStatus,
    installHostService,
    removeHostService,
    restartHost,
  } = useStudio()
  const [open, setOpen] = useState(false)
  const [copiedCmd, setCopiedCmd] = useState(false)
  const [busyAction, setBusyAction] = useState<"install" | "remove" | "restart" | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    void refreshStatus()
    const timer = window.setInterval(() => {
      void refreshStatus()
    }, 5_000)

    return () => window.clearInterval(timer)
  }, [open, refreshStatus])

  useEffect(() => {
    if (!copiedCmd) {
      return
    }
    const timer = window.setTimeout(() => setCopiedCmd(false), 1800)

    return () => window.clearTimeout(timer)
  }, [copiedCmd])

  const isConfigured = Boolean(status && (status.mode === "service" || status.service?.installed))
  const isHealthy = isConfigured && status?.health.status === "healthy"
  const port = status?.port ?? bootstrap.port

  const handleInstall = async () => {
    setBusyAction("install")
    setActionError(null)
    try {
      const res = await installHostService()
      if (!res.ok) {
        setActionError(res.message ?? "Could not install auto-start service.")
      }
    } finally {
      setBusyAction(null)
    }
  }

  const handleRemove = async () => {
    setBusyAction("remove")
    setActionError(null)
    try {
      const res = await removeHostService()
      if (!res.ok) {
        setActionError(res.message ?? "Could not remove auto-start service.")
      }
      setConfirmRemove(false)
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
      setActionError(err instanceof Error ? err.message : "Could not restart babavoss host.")
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {variant === "rail" ? (
          <button
            type="button"
            aria-label={`Voss status :${port}`}
            title={`Voss :${port}${status && !isConfigured ? " (temporary)" : ""}`}
            data-slot="host-status-trigger"
            className={cn(
              "grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition-colors hover:bg-foreground/6",
              RING,
            )}
          >
            <span
              aria-hidden
              className={cn(
                "size-2 shrink-0 rounded-full",
                !status ? "bg-muted-foreground/40" : isHealthy ? "bg-success" : "bg-warning",
              )}
            />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Voss status"
            data-slot="host-status-trigger"
            className={cn(
              "inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-md px-2 font-mono text-badge text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground",
              RING,
            )}
          >
            <span
              aria-hidden
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                !status ? "bg-muted-foreground/40" : isHealthy ? "bg-success" : "bg-warning",
              )}
            />
            <span className="tabular-nums">:{port}</span>
            {status && !isConfigured && <span className="opacity-70">temp</span>}
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent side={popoverSide} align="end" sideOffset={8} className="w-80 p-3">
        {!status ? (
          <p className="text-meta text-muted-foreground">Loading the status of the voss…</p>
        ) : !isConfigured ? (
          <div data-slot="host-onboarding-card" className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-meta font-medium text-foreground">
                <span className="size-1.5 rounded-full bg-warning" aria-hidden />
                <span>Temporary voss</span>
              </span>
              <span className="font-mono text-badge text-muted-foreground tabular-nums">
                v{bootstrap.version} · :{status.port}
              </span>
            </div>

            <p className="text-badge leading-relaxed text-muted-foreground">
              Runs until it is stopped or you log out.
              {status.service.supported
                ? ` Install via ${status.service.manager} to make future runs instant and keep port ${status.port} always on.`
                : ""}
            </p>

            <div className="flex items-center justify-between gap-2 rounded-md bg-foreground/[0.05] px-2 py-1.5 font-mono text-badge text-foreground/90">
              <span className="truncate">{status.service.installCommand}</span>
              <button
                type="button"
                aria-label="Copy install command"
                className={cn(
                  "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-muted-foreground transition-colors hover:text-foreground",
                  RING,
                )}
                onClick={() =>
                  void navigator.clipboard
                    ?.writeText(status.service.installCommand)
                    .then(() => setCopiedCmd(true))
                }
              >
                {copiedCmd ? <CheckIcon className="size-3 text-success" /> : <CopyIcon className="size-3" />}
              </button>
            </div>

            {actionError && <p className="text-badge text-destructive">{actionError}</p>}

            <div className="flex items-center justify-between gap-2 pt-0.5">
              {status.service.supported ? (
                <Button size="xs" disabled={busyAction !== null} onClick={() => void handleInstall()}>
                  <DownloadIcon className="size-3" aria-hidden />
                  <span>{busyAction === "install" ? "Installing…" : "Install auto-start"}</span>
                </Button>
              ) : (
                <span />
              )}
              <Button size="xs" variant="ghost" disabled={busyAction !== null} onClick={() => void handleRestart()}>
                <RefreshCwIcon className={cn("size-3", busyAction === "restart" && "animate-spin")} aria-hidden />
                <span>Restart</span>
              </Button>
            </div>
          </div>
        ) : (
          <div data-slot="host-health-card" className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-meta font-medium text-foreground">
                <span
                  aria-hidden
                  className={cn(
                    "size-1.5 rounded-full",
                    status.health.status === "healthy" ? "bg-success" : "bg-warning",
                  )}
                />
                <span>
                  {status.mode === "service"
                    ? `${status.service.manager} · active`
                    : `${status.service.manager} · configured`}
                </span>
              </span>
              <span className="font-mono text-badge text-muted-foreground tabular-nums">
                pid {status.pid}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-md bg-foreground/[0.04] px-2.5 py-2 font-mono text-badge tabular-nums">
              <div className="flex flex-col">
                <span className="text-muted-foreground">mem</span>
                <span className="text-foreground" title={`Heap ${formatBytes(status.health.heapUsedBytes)}`}>
                  {formatBytes(status.health.rssBytes)}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-muted-foreground">cpu</span>
                <span className="text-foreground">{status.health.cpuPercent.toFixed(1)}%</span>
              </div>
              <div className="flex flex-col">
                <span className="text-muted-foreground">uptime</span>
                <span className="text-foreground">{formatUptime(status.uptimeMs)}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-muted-foreground">babas</span>
                <span
                  className="text-foreground"
                  title={`${status.health.browserBabas} in a tab, ${status.health.headlessBabas} without one`}
                >
                  {status.health.openBabas} awake
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-muted-foreground">clients</span>
                <span className="text-foreground">{status.health.sseClients} live</span>
              </div>
              <div className="flex flex-col">
                <span className="text-muted-foreground">runtime</span>
                <span className="truncate text-foreground">{status.headlessBackend}</span>
              </div>
            </div>

            <div
              className="truncate font-mono text-badge text-muted-foreground/80"
              title={status.service.unitFile ?? status.dataDir}
            >
              {status.service.unitFile ?? status.dataDir}
            </div>

            {actionError && <p className="text-badge text-destructive">{actionError}</p>}

            <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
              <Button size="xs" variant="ghost" disabled={busyAction !== null} onClick={() => void handleRestart()}>
                <RefreshCwIcon className={cn("size-3", busyAction === "restart" && "animate-spin")} aria-hidden />
                <span>{busyAction === "restart" ? "Restarting…" : "Restart"}</span>
              </Button>
              {status.service.installed &&
                (confirmRemove ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="destructive"
                      disabled={busyAction !== null}
                      onClick={() => void handleRemove()}
                    >
                      {busyAction === "remove" ? "Removing…" : "Confirm"}
                    </Button>
                    <Button size="xs" variant="ghost" onClick={() => setConfirmRemove(false)}>
                      Cancel
                    </Button>
                  </span>
                ) : (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => setConfirmRemove(true)}
                  >
                    <Trash2Icon className="size-3" aria-hidden />
                    <span>Uninstall</span>
                  </Button>
                ))}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
