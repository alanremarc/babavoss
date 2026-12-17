// User-level babavoss Home page in the quiet Salience GFM design language: projects, saved pages, user skills, and host daemon

import { useEffect, useState } from "react"
import {
  ArrowUpRightIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  FolderPlusIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  TerminalIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import { Button, cn, Content, Frame, Input, usePref } from "babavoss/ui"
import type { ApiPageSummary } from "../contracts/index.ts"
import type { SkillsView, SkillSummary } from "../core/index.ts"
import { useShell } from "./context.tsx"
import { ProjectMonogram } from "./icons.tsx"
import { Column, Head, Places, plural, RING, Rows, ZoomRow } from "./skills/parts.tsx"
import { GateDots, hurtNote } from "./skills/workspace.tsx"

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

const ROW_GROUND =
  "group relative flex rounded-md transition-colors hover:bg-foreground/[0.04] has-[button:focus-visible]:bg-foreground/[0.06]"

function UserSkillRow({
  skill,
  marked,
  skillPages,
  onOpen,
  onOpenHeadless,
  onOpenPage,
  onKillPage,
}: {
  readonly skill: SkillSummary
  readonly marked: boolean
  readonly skillPages: readonly ApiPageSummary[]
  readonly onOpen: () => void
  readonly onOpenHeadless: () => void
  readonly onOpenPage: (p: ApiPageSummary) => void
  readonly onKillPage: (pageId: string) => void
}) {
  const hurts = skill.status === "warn"
  const note = hurtNote(skill.counts)
  const activeCount = skillPages.filter((p) => p.runtime !== "closed").length

  return (
    <div className="flex flex-col">
      <ZoomRow
        to={`/skills/${encodeURIComponent(skill.slug)}`}
        hint={hurts && note ? note : undefined}
        leading={
          marked ? (
            <span
              aria-hidden
              className={cn("size-1.5 shrink-0 self-center rounded-full", hurts ? "bg-warning" : "bg-transparent")}
            />
          ) : undefined
        }
        title={
          <span className="inline-flex items-baseline gap-2">
            <span className={cn(skill.mapped || skill.hasBaba ? "font-medium" : "text-muted-foreground")}>
              {skill.title}
            </span>
            {skill.hasBaba && <span className="font-mono text-badge text-muted-foreground/80">baba</span>}
            {activeCount > 0 && (
              <span className="font-mono text-badge text-primary tabular-nums">{activeCount} open</span>
            )}
            {hurts && <span className="sr-only"> — {note || "needs a look"}</span>}
          </span>
        }
        subtitle={skill.mapped ? skill.posture || skill.thesis || undefined : skill.draft ? "unbound draft" : "plain prose"}
        meta={
          skill.mapped ? (
            <GateDots gates={skill.gates} />
          ) : skill.budget.rootLines > 0 ? (
            `${skill.budget.rootLines}L`
          ) : undefined
        }
        action={
          skill.hasBaba ? (
            <>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                tip={`Open ${skill.slug} page`}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpen()
                }}
                className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              >
                <PlayIcon className="size-3" />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                tip={`Open ${skill.slug} headless`}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenHeadless()
                }}
                className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              >
                <TerminalIcon className="size-3" />
              </Button>
            </>
          ) : undefined
        }
      />

      {skillPages.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pb-1.5 pl-4">
          {skillPages.map((p) => {
            const isOpen = p.runtime !== "closed"

            return (
              <span
                key={p.pageId}
                className="group/page inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-badge text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
              >
                <button
                  type="button"
                  className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-sm", RING)}
                  onClick={() => onOpenPage(p)}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 rounded-full",
                      p.runtime === "browser"
                        ? "bg-primary"
                        : p.runtime === "headless"
                          ? "bg-warning"
                          : "bg-muted-foreground/40",
                    )}
                  />
                  <span>{p.pageId}</span>
                  <span className="opacity-70">g{p.gen}</span>
                  {!isOpen && <span className="opacity-60">saved</span>}
                </button>
                <button
                  type="button"
                  aria-label={`Kill page ${p.skill} ${p.pageId}`}
                  title="Kill page"
                  className={cn(
                    "ml-0.5 inline-flex cursor-pointer items-center rounded p-0.5 text-muted-foreground/70 opacity-0 transition-opacity hover:text-destructive group-hover/page:opacity-100 focus-visible:opacity-100",
                    RING,
                  )}
                  onClick={() => onKillPage(p.pageId)}
                >
                  <XIcon className="size-2.5" />
                </button>
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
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
  const [unfoldedUserUnmapped, setUnfoldedUserUnmapped] = usePref<boolean>("babavoss.home.showUnmappedUserSkills", false)
  const [showAddForm, setShowAddForm] = useState(false)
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

  const shownUserSkills = userSkills.filter((sk) => sk.mapped || sk.status === "warn" || sk.hasBaba)
  const foldedUserSkills = userSkills.filter((sk) => !sk.mapped && sk.status !== "warn" && !sk.hasBaba)
  const markedUserSkills = shownUserSkills.some((sk) => sk.status === "warn")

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
    void api<SkillsView & { error?: unknown }>("/__api/promptware?scope=home")
      .then((res) => {
        if (res && typeof res === "object" && !("error" in res) && Array.isArray(res.skills)) {
          setUserSkills(res.skills)
        }
      })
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
      setShowAddForm(false)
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

  const openUserSkillPage = (p: ApiPageSummary) => {
    if (p.runtime !== "closed") {
      const owner = projects.find((proj) => proj.path === p.projectDir)
      navigate(
        owner
          ? `/w/${encodeURIComponent(owner.slug)}/pages/${encodeURIComponent(p.pageId)}`
          : `/pages/${encodeURIComponent(p.pageId)}`,
      )
    } else {
      void openSkillPage(p.skill, { pageId: p.pageId })
    }
  }

  return (
    <Frame.Sheet
      headerLabel="babavoss"
      headerNav={<Places meta={`v${bootstrap.version} · :${bootstrap.port}`} />}
    >
      <Content.Prose>
        <Column>
          {/* Projects */}
          <section aria-label="Projects" className="flex flex-col">
            <Head title="Projects" count={projects.length}>
              {activeProject && (
                <button
                  type="button"
                  onClick={() => selectProject(null)}
                  className={cn(
                    "cursor-pointer rounded-sm px-1 font-mono text-badge text-muted-foreground transition-colors hover:text-foreground",
                    RING,
                  )}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                aria-expanded={showAddForm}
                onClick={() => {
                  setShowAddForm((cur) => !cur)
                  setProjectError(null)
                }}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-0.5 rounded-sm px-1 font-mono text-badge text-muted-foreground transition-colors hover:text-foreground",
                  RING,
                )}
              >
                <PlusIcon className="size-3" aria-hidden />
                <span>Add</span>
              </button>
            </Head>

            {(showAddForm || projects.length === 0) && (
              <form
                className="mb-2 flex items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleAddProject()
                }}
              >
                <Input
                  value={newProjectPath}
                  onChange={(e) => setNewProjectPath(e.target.value)}
                  placeholder="/path/to/project or worktree…"
                  className="h-7 flex-1 font-mono text-meta"
                />
                <Button size="xs" type="submit" disabled={addingProject || !newProjectPath.trim()}>
                  <FolderPlusIcon className="size-3" aria-hidden />
                  <span>{addingProject ? "Adding…" : "Add"}</span>
                </Button>
              </form>
            )}

            {projectError && <p className="mb-2 text-meta text-destructive">{projectError}</p>}

            {projects.length === 0 ? (
              <p className="text-body text-muted-foreground">
                No projects yet. Add a repository path above, or run <code className="font-mono">baba open &lt;skill&gt;</code> inside any directory.
              </p>
            ) : (
              <Rows>
                {projects.map((proj) => {
                  const isActive = activeProject?.slug === proj.slug
                  const metaParts = [
                    plural(proj.skillCount, "baba"),
                    proj.openPages > 0 ? `${proj.openPages} open` : "",
                    !proj.exists ? "missing" : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")

                  return (
                    <div
                      key={proj.slug}
                      data-project-card={proj.slug}
                      className={cn(ROW_GROUND, isActive && "bg-foreground/[0.05]")}
                    >
                      <button
                        type="button"
                        onClick={() => selectProject(proj.slug)}
                        onDoubleClick={() => {
                          selectProject(proj.slug)
                          navigate(`/w/${encodeURIComponent(proj.slug)}/skills`)
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-start outline-none"
                      >
                        <span
                          className={cn(
                            "grid size-6 shrink-0 place-items-center rounded-full transition-colors",
                            isActive
                              ? "bg-primary/15 text-primary"
                              : "bg-foreground/[0.06] text-muted-foreground group-hover:text-foreground",
                          )}
                        >
                          <ProjectMonogram
                            name={proj.name}
                            className="inline-flex items-center justify-center text-[10px] font-semibold tracking-tight leading-none uppercase select-none"
                          />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="inline-flex items-baseline gap-2">
                            <span className="truncate text-body font-medium text-foreground">{proj.name}</span>
                            {isActive && <span className="font-mono text-badge text-primary">active</span>}
                          </span>
                          <span className="truncate font-mono text-meta text-muted-foreground" title={proj.path}>
                            {proj.path}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono text-meta text-muted-foreground tabular-nums">
                          {metaParts}
                        </span>
                        <span aria-hidden className="w-16 shrink-0" />
                      </button>

                      <span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-0.5">
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          tip={`Open ${proj.name} baba`}
                          onClick={() => {
                            selectProject(proj.slug)
                            navigate(`/w/${encodeURIComponent(proj.slug)}/skills`)
                          }}
                          className={cn(
                            "h-6 gap-0.5 px-1.5 font-mono text-badge transition-opacity",
                            isActive ? "opacity-90" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                          )}
                        >
                          <span>baba</span>
                          <ArrowUpRightIcon className="size-3" aria-hidden />
                        </Button>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Remove ${proj.name}`}
                          tip={`Remove ${proj.name}`}
                          onClick={() => void removeProject(proj.slug)}
                          className="text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100"
                        >
                          <XIcon className="size-3" />
                        </Button>
                      </span>
                    </div>
                  )
                })}
              </Rows>
            )}
          </section>

          {/* Saved pages for the currently selected project */}
          {activeProject && closedSaved.length > 0 && (
            <section aria-label="Recent saved pages" className="flex flex-col">
              <Head title={`Saved · ${activeProject.name}`} count={closedSaved.length}>
                {closedSaved.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void Promise.all(closedSaved.map((p) => deletePage(p.pageId)))}
                    className={cn(
                      "cursor-pointer rounded-sm px-1 font-mono text-badge text-muted-foreground transition-colors hover:text-destructive",
                      RING,
                    )}
                  >
                    Kill all
                  </button>
                )}
              </Head>
              <Rows>
                {closedSaved.map((p) => (
                  <div key={p.pageId} className={ROW_GROUND}>
                    <button
                      type="button"
                      onClick={() =>
                        void openSkillPage(p.skill, {
                          pageId: p.pageId,
                          projectSlug: activeProject.slug,
                        })
                      }
                      className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-2.5 rounded-md px-2 py-1.5 text-start outline-none"
                    >
                      <span className="truncate text-body font-medium text-foreground">{p.skill}</span>
                      <span className="truncate font-mono text-meta text-muted-foreground">{p.pageId}</span>
                      <span className="ml-auto shrink-0 font-mono text-meta text-muted-foreground tabular-nums">
                        gen {p.gen}
                      </span>
                      <span aria-hidden className="w-7 shrink-0" />
                    </button>
                    <span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center">
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`Kill saved page ${p.skill} ${p.pageId}`}
                        tip="Kill saved page"
                        onClick={() => void deletePage(p.pageId)}
                        className="text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <XIcon className="size-3" />
                      </Button>
                    </span>
                  </div>
                ))}
              </Rows>
            </section>
          )}

          {/* User-level skills (~/.agents/skills, ~/.claude/skills, ~/.surface/skills) */}
          {userSkills.length > 0 && (
            <section aria-label="User skills" className="flex flex-col gap-4">
              {shownUserSkills.length > 0 && (
                <div className="flex flex-col">
                  <Head title="From home" count={shownUserSkills.length} />
                  <Rows>
                    {shownUserSkills.map((sk) => (
                      <UserSkillRow
                        key={sk.slug}
                        skill={sk}
                        marked={markedUserSkills}
                        skillPages={pages.filter((p) => p.skill === sk.slug && (p.runtime !== "closed" || p.hasSave))}
                        onOpen={() => void openSkillPage(sk.slug)}
                        onOpenHeadless={() => void openSkillPage(sk.slug, { headless: true })}
                        onOpenPage={openUserSkillPage}
                        onKillPage={(id) => void deletePage(id)}
                      />
                    ))}
                  </Rows>
                </div>
              )}

              {foldedUserSkills.length > 0 && (
                <div className="flex flex-col">
                  <button
                    type="button"
                    aria-expanded={unfoldedUserUnmapped}
                    onClick={() => setUnfoldedUserUnmapped(!unfoldedUserUnmapped)}
                    className={cn(
                      "flex cursor-pointer items-center gap-1 self-start rounded-sm pb-1 text-muted-foreground hover:text-foreground",
                      RING,
                    )}
                  >
                    <span className="text-badge font-semibold tracking-wider uppercase">
                      {shownUserSkills.length > 0 ? "Unmapped in home" : "From home"}
                    </span>
                    <span className="font-mono text-badge tabular-nums opacity-70">{foldedUserSkills.length}</span>
                    <ChevronRightIcon
                      aria-hidden
                      className={cn(
                        "size-glyph transition-transform motion-reduce:transition-none",
                        unfoldedUserUnmapped && "rotate-90",
                      )}
                    />
                  </button>
                  {unfoldedUserUnmapped && (
                    <Rows>
                      {foldedUserSkills.map((sk) => (
                        <UserSkillRow
                          key={sk.slug}
                          skill={sk}
                          marked={false}
                          skillPages={pages.filter((p) => p.skill === sk.slug && (p.runtime !== "closed" || p.hasSave))}
                          onOpen={() => void openSkillPage(sk.slug)}
                          onOpenHeadless={() => void openSkillPage(sk.slug, { headless: true })}
                          onOpenPage={openUserSkillPage}
                          onKillPage={(id) => void deletePage(id)}
                        />
                      ))}
                    </Rows>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Host daemon onboarding (ephemeral fallback) OR quiet health strip */}
          {status && !isConfigured && stayTemporary && (
            <section aria-label="Host" className="flex flex-col">
              <Head title="Host">
                <button
                  type="button"
                  onClick={() => setStayTemporary(false)}
                  className={cn(
                    "cursor-pointer rounded-sm px-1 font-mono text-badge text-muted-foreground transition-colors hover:text-foreground",
                    RING,
                  )}
                >
                  Set up auto-start
                </button>
              </Head>
              <div className="flex items-center justify-between gap-2 border-y border-border/60 py-2 text-meta text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <span className="size-1.5 rounded-full bg-warning" aria-hidden />
                  <span>Temporary session server</span>
                </span>
                <span className="font-mono text-badge tabular-nums">127.0.0.1:{status.port}</span>
              </div>
            </section>
          )}

          {status && !isConfigured && !stayTemporary && (
            <section aria-label="Host" data-slot="host-onboarding-card" className="flex flex-col gap-2.5">
              <Head title="Host">
                <span className="font-mono text-badge text-muted-foreground">temporary · :{status.port}</span>
              </Head>
              <div className="flex flex-col gap-3 border-y border-border/60 py-3">
                <p className="text-meta text-muted-foreground">
                  Running as a temporary session server — agents never install auto-start services without your consent.
                  {status.service.supported ? ` Install via ${status.service.manager} to keep babavoss always reachable.` : ""}
                </p>

                <div className="flex items-center justify-between gap-2 rounded-md bg-foreground/[0.04] px-2.5 py-1.5 font-mono text-badge text-foreground/90">
                  <span className="truncate">{status.service.installCommand}</span>
                  <button
                    type="button"
                    aria-label="Copy install command"
                    className={cn(
                      "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground transition-colors hover:text-foreground",
                      RING,
                    )}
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

                {actionError && <p className="text-meta text-destructive">{actionError}</p>}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {status.service.supported && (
                      <Button size="xs" disabled={busyAction !== null} onClick={() => void handleInstall()}>
                        <DownloadIcon className="size-3" aria-hidden />
                        <span>{busyAction === "install" ? "Installing…" : "Install auto-start daemon"}</span>
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-muted-foreground"
                      disabled={busyAction !== null}
                      onClick={() => setStayTemporary(true)}
                    >
                      Stay temporary
                    </Button>
                  </div>
                  <Button size="xs" variant="ghost" disabled={busyAction !== null} onClick={() => void handleRestart()}>
                    <RefreshCwIcon className={cn("size-3", busyAction === "restart" && "animate-spin")} aria-hidden />
                    <span>Restart</span>
                  </Button>
                </div>
              </div>
            </section>
          )}

          {status && isConfigured && (
            <section aria-label="Host" data-slot="host-health-card" className="flex flex-col">
              <Head title="Host">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleRestart()}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 font-mono text-badge text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50",
                    RING,
                  )}
                >
                  <RefreshCwIcon className={cn("size-3", busyAction === "restart" && "animate-spin")} aria-hidden />
                  <span>{busyAction === "restart" ? "Restarting…" : "Restart"}</span>
                </button>
                {status.service.installed && (
                  confirmRemove ? (
                    <span className="inline-flex items-center gap-1 pl-1">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleRemove()}
                        className={cn(
                          "cursor-pointer rounded-sm px-1 font-mono text-badge text-destructive transition-colors hover:underline",
                          RING,
                        )}
                      >
                        {busyAction === "remove" ? "Removing…" : "Confirm"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemove(false)}
                        className={cn(
                          "cursor-pointer rounded-sm px-1 font-mono text-badge text-muted-foreground transition-colors hover:text-foreground",
                          RING,
                        )}
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRemove(true)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 font-mono text-badge text-muted-foreground transition-colors hover:text-destructive",
                        RING,
                      )}
                    >
                      <Trash2Icon className="size-3" aria-hidden />
                      <span>Uninstall</span>
                    </button>
                  )
                )}
              </Head>

              <div className="flex flex-col gap-1.5 border-y border-border/60 py-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-2 text-body font-medium text-foreground">
                    <span
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        status.health.status === "healthy" ? "bg-success" : "bg-warning",
                      )}
                      aria-hidden
                    />
                    <span>
                      {status.mode === "service"
                        ? `${status.service.manager} · active`
                        : `${status.service.manager} · configured`}
                    </span>
                    <span className="font-mono text-badge font-normal text-muted-foreground tabular-nums">
                      pid {status.pid}
                    </span>
                  </span>

                  <span className="flex flex-wrap items-baseline gap-x-3 font-mono text-meta text-muted-foreground tabular-nums">
                    <span title={`Heap ${formatBytes(status.health.heapUsedBytes)}`}>
                      {formatBytes(status.health.rssBytes)}
                    </span>
                    <span>{status.health.cpuPercent.toFixed(1)}% cpu</span>
                    <span>up {formatUptime(status.uptimeMs)}</span>
                    <span title={`${status.health.browserPages} tab · ${status.health.headlessPages} headless`}>
                      {status.health.openPages} open
                    </span>
                    <span>{status.health.sseClients} live</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-2 font-mono text-badge text-muted-foreground/80">
                  <span className="truncate" title={status.service.unitFile ?? status.home}>
                    {status.service.unitFile ?? status.home}
                  </span>
                  <span className="shrink-0">{status.headlessBackend}</span>
                </div>

                {actionError && <p className="text-meta text-destructive">{actionError}</p>}
              </div>
            </section>
          )}
        </Column>
      </Content.Prose>
    </Frame.Sheet>
  )
}
