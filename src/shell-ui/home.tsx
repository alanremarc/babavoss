// User-level BabaShell Home page: multi-project explorer, recent checkpoints, daemon onboarding, and configured host health

import { useEffect, useState } from "react"
import {
  ActivityIcon,
  ArrowUpRightIcon,
  CheckIcon,
  CopyIcon,
  CpuIcon,
  DownloadIcon,
  FolderGit2Icon,
  FolderPlusIcon,
  HardDriveIcon,
  MicroscopeIcon,
  PlayIcon,
  RefreshCwIcon,
  ServerIcon,
  TerminalIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import { Badge, Button, cn, Frame, Input } from "babavoss/ui"
import type { SkillsView, SkillSummary } from "../core/index.ts"
import { useShell } from "./context.tsx"
import { ProjectMonogram } from "./icons.tsx"
import { Places } from "./skills/parts.tsx"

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
    navigate,
    api,
    projects,
    activeProject,
    selectProject,
    pages,
    status,
    addProject,
    removeProject,
    openSkillPage,
    deletePage,
    refreshStatus,
    installHostService,
    removeHostService,
    restartHost,
  } = useShell()
  const [userSkills, setUserSkills] = useState<readonly SkillSummary[]>([])
  const [newProjectPath, setNewProjectPath] = useState("")
  const [projectError, setProjectError] = useState<string | null>(null)
  const [addingProject, setAddingProject] = useState(false)
  const [copiedCmd, setCopiedCmd] = useState(false)
  const [stayTemporary, setStayTemporary] = useState(false)
  const [busyAction, setBusyAction] = useState<"install" | "remove" | "restart" | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const closedSaved = activeProject
    ? pages.filter((p) => p.runtime === "closed" && p.hasSave && p.projectDir === activeProject.path)
    : []
  const isHomeVisible = route === "/"
  const isConfigured = Boolean(status && (status.mode === "service" || status.service?.installed))

  useEffect(() => {
    if (!copiedCmd) {
      return
    }
    const timer = setTimeout(() => setCopiedCmd(false), 1500)

    return () => clearTimeout(timer)
  }, [copiedCmd])

  // Quietly poll host health + resources and load user-level skills while Home is visible
  useEffect(() => {
    if (!isHomeVisible) {
      return
    }
    void refreshStatus()
    void api<SkillsView>("/__api/promptware?scope=home")
      .then((res) => setUserSkills(res.skills ?? []))
      .catch(() => {})
    const timer = setInterval(() => {
      void refreshStatus()
    }, 3_000)

    return () => clearInterval(timer)
  }, [isHomeVisible, refreshStatus, api])

  const handleAddProject = async () => {
    const trimmed = newProjectPath.trim()

    if (!trimmed) {
      return
    }
    setAddingProject(true)
    setProjectError(null)
    try {
      const created = await addProject(trimmed)
      setNewProjectPath("")
      selectProject(created.slug)
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : String(err))
    } finally {
      setAddingProject(false)
    }
  }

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
    <Frame.Sheet
      headerLabel="babavoss"
      headerNav={<Places meta={`v${bootstrap.version} · :${bootstrap.port}`} />}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-6 text-body">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          {/* User-level Project Explorer */}
          <section aria-label="Projects" className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <h1 className="text-title font-semibold tracking-tight text-foreground">Projects</h1>
                <p className="text-meta text-muted-foreground">
                  Pick a project to open its babas and Salience GFM skills workbench, or add a local repository path.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {activeProject && (
                  <button
                    type="button"
                    className="cursor-pointer font-mono text-badge text-muted-foreground transition-colors hover:text-foreground"
                    onClick={() => selectProject(null)}
                  >
                    Clear active
                  </button>
                )}
                <span className="font-mono text-badge text-muted-foreground tabular-nums">
                  {projects.length} {projects.length === 1 ? "workspace" : "workspaces"}
                </span>
              </div>
            </div>

            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void handleAddProject()
              }}
            >
              <Input
                value={newProjectPath}
                onChange={(e) => setNewProjectPath(e.target.value)}
                placeholder="/path/to/project or worktree…"
                className="h-8 flex-1 font-mono text-meta"
              />
              <Button size="sm" type="submit" disabled={addingProject || !newProjectPath.trim()}>
                <FolderPlusIcon className="size-3.5" aria-hidden />
                <span>{addingProject ? "Adding…" : "Add project"}</span>
              </Button>
            </form>

            {projectError && (
              <p className="rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-meta text-destructive">
                {projectError}
              </p>
            )}

            {projects.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-border bg-card/50 p-6 text-center">
                <FolderGit2Icon className="size-5 text-muted-foreground/70" aria-hidden />
                <p className="text-body font-medium text-foreground">No projects registered yet</p>
                <p className="text-meta text-muted-foreground">
                  Add a project directory above, or run <code className="font-mono">baba open &lt;skill&gt;</code> inside any repository to register it automatically.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {projects.map((proj) => {
                  const isActive = activeProject?.slug === proj.slug

                  return (
                    <div
                      key={proj.slug}
                      data-project-card={proj.slug}
                      className={cn(
                        "group flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card/80 px-3.5 py-3 shadow-xs transition-colors",
                        isActive ? "border-primary/70 ring-1 ring-primary/25" : "border-border hover:border-foreground/25",
                      )}
                    >
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 text-left outline-none"
                        onClick={() => selectProject(proj.slug)}
                      >
                        <span
                          className={cn(
                            "mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg",
                            isActive ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground group-hover:text-foreground",
                          )}
                        >
                          <ProjectMonogram
                            name={proj.name}
                            className="inline-flex items-center justify-center text-[11px] font-semibold tracking-tight leading-none uppercase select-none"
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-medium text-foreground">{proj.name}</span>
                            {isActive && (
                              <Badge variant="secondary" className="text-badge">
                                Active
                              </Badge>
                            )}
                            {!proj.exists && (
                              <Badge variant="destructive" className="text-badge">
                                missing
                              </Badge>
                            )}
                            {proj.openPages > 0 && (
                              <Badge variant="default" className="font-mono text-badge tabular-nums">
                                {proj.openPages} open
                              </Badge>
                            )}
                            <Badge variant="outline" className="font-mono text-badge text-muted-foreground tabular-nums">
                              {proj.skillCount} {proj.skillCount === 1 ? "baba" : "babas"}
                            </Badge>
                          </div>
                          <div className="truncate font-mono text-badge text-muted-foreground" title={proj.path}>
                            {proj.path}
                          </div>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            selectProject(proj.slug)
                            navigate(`/w/${encodeURIComponent(proj.slug)}/skills`)
                          }}
                        >
                          <MicroscopeIcon className="size-3" aria-hidden />
                          <span>baba</span>
                          <ArrowUpRightIcon className="size-3 text-muted-foreground" aria-hidden />
                        </Button>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Remove ${proj.name}`}
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => void removeProject(proj.slug)}
                        >
                          <XIcon className="size-3" />
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          {/* Recent saved pages for the currently selected project */}
          {activeProject && closedSaved.length > 0 && (
            <section aria-label="Recent saved pages" className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">
                  Saved pages · {activeProject.name} ({closedSaved.length})
                </span>
                {closedSaved.length > 1 && (
                  <button
                    type="button"
                    className="cursor-pointer font-mono text-badge text-muted-foreground transition-colors hover:text-destructive"
                    onClick={() => void Promise.all(closedSaved.map((p) => deletePage(p.pageId)))}
                  >
                    Kill all
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {closedSaved.map((p) => (
                  <div
                    key={p.pageId}
                    className="inline-flex items-center overflow-hidden rounded-md border border-border bg-card/80 text-meta shadow-xs"
                  >
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-foreground transition-colors hover:bg-accent"
                      onClick={() =>
                        void openSkillPage(p.skill, {
                          pageId: p.pageId,
                          projectSlug: activeProject.slug,
                        })
                      }
                    >
                      <span className="font-medium">{p.skill}</span>
                      <span className="font-mono text-badge text-muted-foreground">{p.pageId}</span>
                      <span className="font-mono text-badge text-muted-foreground/75">g{p.gen}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Kill saved page ${p.skill} ${p.pageId}`}
                      title="Kill saved page"
                      className="inline-flex cursor-pointer items-center border-l border-border/70 px-1.5 py-1 text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive"
                      onClick={() => void deletePage(p.pageId)}
                    >
                      <XIcon className="size-3" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* User-level skills (~/.agents/skills, ~/.claude/skills, ~/.surface/skills) */}
          {userSkills.length > 0 && (
            <section aria-label="User skills" className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-badge font-semibold tracking-wider text-muted-foreground uppercase">
                    User skills
                  </h2>
                </div>
                <span className="font-mono text-badge text-muted-foreground tabular-nums">
                  {userSkills.length} in ~
                </span>
              </div>
              <div className="flex flex-col divide-y divide-border/60 rounded-xl border border-border bg-card/80 shadow-xs">
                {userSkills.map((sk) => {
                  const userSkillPages = pages.filter((p) => p.skill === sk.slug && (p.runtime !== "closed" || p.hasSave))
                  const activeUserPages = userSkillPages.filter((p) => p.runtime !== "closed")

                  return (
                    <div
                      key={sk.slug}
                      className="group flex flex-col gap-2 px-3.5 py-2.5 transition-colors hover:bg-foreground/[0.03]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left outline-none"
                          onClick={() => navigate(`/skills/${encodeURIComponent(sk.slug)}`)}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "size-1.5 shrink-0 rounded-full",
                              sk.status === "warn" ? "bg-warning" : sk.hasBaba ? "bg-primary" : "bg-muted-foreground/40",
                            )}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-body font-medium text-foreground">{sk.title}</span>
                              {sk.hasBaba && (
                                <Badge variant="secondary" className="text-badge font-normal">
                                  baba
                                </Badge>
                              )}
                              {activeUserPages.length > 0 && (
                                <Badge variant="default" className="font-mono text-badge tabular-nums">
                                  {activeUserPages.length} open
                                </Badge>
                              )}
                            </div>
                            {(sk.posture || sk.thesis) && (
                              <p className="truncate text-meta text-muted-foreground">{sk.posture || sk.thesis}</p>
                            )}
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-1">
                          <span className="mr-1 font-mono text-badge text-muted-foreground tabular-nums">
                            {sk.budget.rootLines}L
                          </span>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => navigate(`/skills/${encodeURIComponent(sk.slug)}`)}
                          >
                            Inspect
                          </Button>
                          {sk.hasBaba && (
                            <>
                              <Button
                                size="xs"
                                variant="outline"
                                onClick={() => void openSkillPage(sk.slug)}
                              >
                                <PlayIcon className="size-3" aria-hidden />
                                Open
                              </Button>
                              <Button
                                size="icon-xs"
                                variant="ghost"
                                title="Open headless"
                                onClick={() => void openSkillPage(sk.slug, { headless: true })}
                              >
                                <TerminalIcon className="size-3" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>

                      {userSkillPages.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pl-4">
                          {userSkillPages.map((p) => (
                            <div
                              key={p.pageId}
                              className="inline-flex items-center overflow-hidden rounded-md border border-border bg-background/80 text-badge"
                            >
                              <button
                                type="button"
                                className="inline-flex cursor-pointer items-center gap-1.5 px-2 py-0.5 text-foreground hover:bg-accent"
                                onClick={() =>
                                  p.runtime === "closed"
                                    ? void openSkillPage(p.skill, { pageId: p.pageId })
                                    : navigate(`/pages/${encodeURIComponent(p.pageId)}`)
                                }
                              >
                                <span
                                  aria-hidden
                                  className={cn(
                                    "size-1.5 rounded-full",
                                    p.runtime === "browser" ? "bg-success" : p.runtime === "headless" ? "bg-info" : "bg-muted-foreground/50",
                                  )}
                                />
                                <span className="font-mono">{p.pageId}</span>
                                <span className="font-mono text-muted-foreground">g{p.gen}</span>
                              </button>
                              <button
                                type="button"
                                aria-label={`Kill page ${p.pageId}`}
                                title="Kill page"
                                className="inline-flex cursor-pointer items-center border-l border-border/70 px-1 py-0.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                                onClick={() => void deletePage(p.pageId)}
                              >
                                <XIcon className="size-2.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {/* Host onboarding (ephemeral fallback) OR configured daemon health & resources */}
          {status && !isConfigured && stayTemporary && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-card/60 px-3.5 py-2 text-meta text-muted-foreground">
              <div className="flex items-center gap-2">
                <span className="size-1.5 rounded-full bg-warning" aria-hidden />
                <span>Temporary session server</span>
              </div>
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
              <div className="flex items-start gap-2.5">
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
                    <Button size="sm" disabled={busyAction !== null} onClick={() => void handleInstall()}>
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
                <Button size="xs" variant="outline" disabled={busyAction !== null} onClick={() => void handleRestart()}>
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
                <Button size="xs" variant="outline" disabled={busyAction !== null} onClick={() => void handleRestart()}>
                  <RefreshCwIcon className={cn("size-3", busyAction === "restart" && "animate-spin")} aria-hidden />
                  <span>{busyAction === "restart" ? "Restarting…" : "Restart"}</span>
                </Button>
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

          <footer className="flex flex-wrap justify-center gap-x-3 pt-2 text-badge text-muted-foreground">
            <span>babavoss {bootstrap.version}</span>
            <span className="font-mono tabular-nums">:{bootstrap.port}</span>
            {status && <span className="font-mono">{status.headlessBackend}</span>}
          </footer>
        </div>
      </div>
    </Frame.Sheet>
  )
}
