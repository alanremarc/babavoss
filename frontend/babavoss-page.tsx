// Workspace Skills & Tasks launcher rendered inside StudioModal (/skills): auto-focused Spotlight filter, Skills -> Tasks split, and Promptware/Audit/Settings jumps

import { createContext, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import {
  ActivityIcon,
  ArrowLeftIcon,
  CornerDownLeftIcon,
  FileTextIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Settings2Icon,
  XIcon,
} from "lucide-react"
import { cn } from "babavoss/ui"
import type { ApiProjectSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import type { SkillEntry } from "./skill-entry.ts"
import { hurtNote } from "./skills/workspace.tsx"
import { cleanTabTitle, TabPill } from "./tab-pill.tsx"
import { WorkspaceAvatar } from "./workspace-icon.tsx"
import { workspaceLabel } from "./workspace-switcher.tsx"

export type HomeView = "skills" | "audit" | "settings"

interface ShellMenuLayout {
  readonly isWide: boolean
  readonly openWorkspaces: () => void
  readonly closeMenu: () => void
}

const ShellMenuLayoutContext = createContext<ShellMenuLayout>({
  isWide: true,
  openWorkspaces: () => {},
  closeMenu: () => {},
})

export function useShellMenuLayout(): ShellMenuLayout {
  return useContext(ShellMenuLayoutContext)
}

function useIsWide(query = "(min-width: 640px)"): boolean {
  const [matches, setMatches] = useState<boolean>(() =>
    typeof matchMedia === "function" ? matchMedia(query).matches : true,
  )

  useEffect(() => {
    if (typeof matchMedia !== "function") {
      return
    }
    const mq = matchMedia(query)
    setMatches(mq.matches)
    const onChange = () => setMatches(mq.matches)
    mq.addEventListener("change", onChange)

    return () => mq.removeEventListener("change", onChange)
  }, [query])

  return matches
}

function skillMatches(entry: SkillEntry, tokens: readonly string[]): boolean {
  if (tokens.length === 0) {
    return true
  }
  const haystack = [
    entry.skill,
    entry.title,
    entry.description,
    entry.promptware?.posture ?? "",
    entry.promptware?.thesis ?? "",
    ...entry.savedTabs.map((t) => `${t.taskId} ${cleanTabTitle(t)}`),
  ]
    .join(" ")
    .toLowerCase()

  return tokens.every((tok) => haystack.includes(tok))
}

function projectMatches(proj: ApiProjectSummary, tokens: readonly string[]): boolean {
  if (tokens.length === 0) {
    return true
  }
  const label = workspaceLabel(proj, proj.isWorktree)
  const haystack = [label, proj.name, proj.branch ?? "", proj.displayPath ?? "", proj.path]
    .join(" ")
    .toLowerCase()

  return tokens.every((tok) => haystack.includes(tok))
}

/** Full-modal Workspace Skills & Tasks picker rendered inside `StudioModal` on `/skills`. */
export function SkillsLauncher() {
  const {
    projects,
    activeProject,
    skillEntries,
    openingSkills,
    selectProject,
    openSkillTask,
    navigate,
    refreshCore,
  } = useStudio()

  const isWide = useIsWide()
  const [query, setQuery] = useState("")
  const [selectedSkill, setSelectedSkill] = useState<string | null>(null)
  const [narrowPane, setNarrowPane] = useState<"skills" | "tasks">("skills")
  const filterRef = useRef<HTMLInputElement | null>(null)
  const skillRowRefs = useRef<Array<HTMLDivElement | null>>([])

  const trimmed = query.trim()
  const tokens = useMemo(() => trimmed.toLowerCase().split(/\s+/).filter(Boolean), [trimmed])

  const visibleSkills = useMemo(
    () => skillEntries.filter((entry) => skillMatches(entry, tokens)),
    [skillEntries, tokens],
  )

  const matchingWorkspaces = useMemo(
    () =>
      tokens.length > 0
        ? projects.filter((p) => p.slug !== activeProject?.slug && projectMatches(p, tokens))
        : [],
    [projects, activeProject?.slug, tokens],
  )

  // Auto-focus Spotlight filter when the launcher mounts.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      filterRef.current?.focus({ preventScroll: true })
    })

    return () => cancelAnimationFrame(raf)
  }, [])

  // Keep a valid skill selected whenever workspace or filter changes.
  useEffect(() => {
    if (visibleSkills.length === 0) {
      setSelectedSkill(null)

      return
    }
    if (!selectedSkill || !visibleSkills.some((e) => e.skill === selectedSkill)) {
      const firstRunnable = visibleSkills.find((e) => e.hasUi)
      setSelectedSkill((firstRunnable ?? visibleSkills[0]!).skill)
    }
  }, [visibleSkills, selectedSkill])

  // Reset narrow drill-in when switching workspace.
  useEffect(() => {
    setNarrowPane("skills")
  }, [activeProject?.slug])

  const activeEntry = visibleSkills.find((e) => e.skill === selectedSkill) ?? visibleSkills[0] ?? null
  const activeIdx = activeEntry ? visibleSkills.findIndex((e) => e.skill === activeEntry.skill) : -1
  const projectOpts = activeProject ? { projectSlug: activeProject.slug } : {}

  const stashedTasks = activeEntry
    ? activeEntry.savedTabs.filter((tab) => {
        if (tokens.length === 0) {
          return true
        }
        const skillSelf = `${activeEntry.skill} ${activeEntry.title} ${activeEntry.description}`.toLowerCase()
        if (tokens.every((t) => skillSelf.includes(t))) {
          return true
        }
        const tabText = `${tab.taskId} ${cleanTabTitle(tab)}`.toLowerCase()

        return tokens.every((t) => tabText.includes(t))
      })
    : []

  const launchNew = (entry: SkillEntry) => {
    if (!entry.hasUi) {
      if (entry.promptware) {
        navigate(entry.promptware.at)
      }

      return
    }
    void openSkillTask(entry.skill, projectOpts)
  }

  const popStashed = (entry: SkillEntry, taskId: string) => {
    void openSkillTask(entry.skill, { taskId, ...projectOpts })
  }

  const stepWorkspace = (delta: number) => {
    if (projects.length <= 1) {
      return
    }
    const curIdx = projects.findIndex((p) => p.slug === activeProject?.slug)
    const nextIdx = ((curIdx < 0 ? 0 : curIdx) + delta + projects.length) % projects.length
    const target = projects[nextIdx]
    if (target) {
      selectProject(target.slug)
    }
  }

  const handleFilterKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || (e.ctrlKey && e.key.toLowerCase() === "n")) {
      if (visibleSkills.length === 0) {
        return
      }
      e.preventDefault()
      const next = (activeIdx + 1) % visibleSkills.length
      setSelectedSkill(visibleSkills[next]!.skill)
      skillRowRefs.current[next]?.scrollIntoView({ block: "nearest" })

      return
    }
    if (e.key === "ArrowUp" || (e.ctrlKey && e.key.toLowerCase() === "p")) {
      if (visibleSkills.length === 0) {
        return
      }
      e.preventDefault()
      const next = (activeIdx - 1 + visibleSkills.length) % visibleSkills.length
      setSelectedSkill(visibleSkills[next]!.skill)
      skillRowRefs.current[next]?.scrollIntoView({ block: "nearest" })

      return
    }
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && (!query || e.altKey)) {
      e.preventDefault()
      stepWorkspace(e.key === "ArrowRight" ? 1 : -1)

      return
    }
    if (e.key === "Enter") {
      e.preventDefault()
      if (activeEntry) {
        if (tokens.length > 0 && stashedTasks.length === 1) {
          const skillSelf = `${activeEntry.skill} ${activeEntry.title}`.toLowerCase()
          if (!tokens.every((t) => skillSelf.includes(t))) {
            popStashed(activeEntry, stashedTasks[0]!.taskId)

            return
          }
        }
        launchNew(activeEntry)
      } else if (matchingWorkspaces.length > 0) {
        selectProject(matchingWorkspaces[0]!.slug)
        setQuery("")
      } else if (trimmed) {
        navigate(`/workspaces/new?q=${encodeURIComponent(trimmed)}`)
      }

      return
    }
    if (e.key === "Escape" && query) {
      e.preventDefault()
      e.stopPropagation()
      setQuery("")
    }
  }

  const showSkillsCol = isWide || narrowPane === "skills"
  const showTasksCol = isWide || narrowPane === "tasks"
  const activeBase = activeEntry ? `/skills/${encodeURIComponent(activeEntry.skill)}` : ""
  const isOpeningActive = activeEntry ? openingSkills.has(activeEntry.skill) : false

  return (
    <div data-slot="skills-launcher" className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Edge-to-edge Spotlight filter bar */}
      <div className="flex h-10 shrink-0 items-center gap-2.5 border-b border-border-subtle bg-background px-4">
        <SearchIcon className="size-3.5 shrink-0 text-subtle-foreground" aria-hidden />
        <input
          ref={filterRef}
          type="text"
          value={query}
          aria-label="Filter skills, stashed tasks, or workspaces"
          placeholder={`Filter skills or stashed tasks in ${activeProject?.name ?? "workspace"}…`}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleFilterKeyDown}
          className="min-w-0 flex-1 bg-transparent text-body text-foreground placeholder:text-subtle-foreground outline-none"
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear filter"
            onClick={() => {
              setQuery("")
              filterRef.current?.focus()
            }}
            className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-subtle-foreground hover:text-foreground"
          >
            <XIcon className="size-3" aria-hidden />
          </button>
        ) : (
          <span className="hidden items-center gap-1.5 font-mono text-[10px] text-subtle-foreground sm:inline-flex">
            <kbd className="rounded border border-border-subtle bg-sidebar px-1 py-0.5">↑↓</kbd>
            <span>skill</span>
            <kbd className="rounded border border-border-subtle bg-sidebar px-1 py-0.5">←→</kbd>
            <span>workspace</span>
            <kbd className="rounded border border-border-subtle bg-sidebar px-1 py-0.5">↵</kbd>
            <span>launch</span>
          </span>
        )}
      </div>

      {/* 2-column Skills -> Tasks split (1-column drill-in on narrow) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showSkillsCol && (
          <section
            aria-label="Skills"
            data-slot="launcher-skills-column"
            className={cn(
              "flex min-h-0 flex-col overflow-hidden bg-sidebar/30",
              isWide ? "w-72 shrink-0 border-r border-border-subtle lg:w-80" : "min-w-0 flex-1",
            )}
          >
            <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-3">
              <span className="text-badge font-medium text-muted-foreground">Skills</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-badge text-subtle-foreground tabular-nums">
                  {visibleSkills.length}
                </span>
                <button
                  type="button"
                  title="Rescan skills"
                  aria-label="Rescan skills"
                  onClick={() => void refreshCore()}
                  className="grid size-5 cursor-pointer place-items-center rounded text-subtle-foreground hover:bg-foreground/[0.06] hover:text-foreground"
                >
                  <RefreshCwIcon className="size-3" aria-hidden />
                </button>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5">
              {visibleSkills.map((entry, idx) => {
                const selected = entry.skill === activeEntry?.skill
                const pw = entry.promptware
                const hurts = pw?.status === "warn"
                const note = pw ? hurtNote(pw.counts) : ""
                const subtitle = pw
                  ? pw.mapped
                    ? pw.posture || pw.thesis || ""
                    : pw.draft
                      ? "unbound draft"
                      : "promptware"
                  : entry.description || ""
                const stashedCount = entry.savedTabs.length

                return (
                  <div
                    key={entry.skill}
                    ref={(el) => {
                      skillRowRefs.current[idx] = el
                    }}
                    data-slot="skill-row"
                    data-skill={entry.skill}
                    data-state={selected ? "active" : "idle"}
                    className={cn(
                      "group/row relative flex items-center gap-2 rounded-[5px] border px-2.5 py-2 text-left transition-colors",
                      selected
                        ? "border-border-subtle bg-foreground/[0.08]"
                        : "border-transparent hover:bg-foreground/[0.04]",
                    )}
                  >
                    <button
                      type="button"
                      title={hurts && note ? note : subtitle || entry.title}
                      onClick={() => {
                        setSelectedSkill(entry.skill)
                        if (!isWide) {
                          setNarrowPane("tasks")
                        }
                      }}
                      onDoubleClick={() => launchNew(entry)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left outline-none after:absolute after:inset-0 after:rounded-[5px] focus-visible:after:ring-2 focus-visible:after:ring-ring"
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          hurts
                            ? "bg-warning"
                            : entry.hasUi
                              ? "bg-foreground/55"
                              : entry.hasBaba
                                ? "bg-foreground/35"
                                : "bg-muted-foreground/25",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body font-medium text-foreground">
                          {entry.title}
                        </span>
                        {subtitle && (
                          <span className="block truncate text-badge text-muted-foreground">
                            {subtitle}
                          </span>
                        )}
                      </span>
                    </button>

                    {stashedCount > 0 && (
                      <span className="relative z-10 shrink-0 rounded bg-foreground/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                        {stashedCount}
                      </span>
                    )}

                    {entry.hasUi && (
                      <button
                        type="button"
                        title={`New ${entry.title} task`}
                        aria-label={`New ${entry.skill} task`}
                        data-action="quick-new-tab"
                        onClick={() => launchNew(entry)}
                        className="relative z-10 grid size-6 shrink-0 cursor-pointer place-items-center rounded-[4px] text-muted-foreground transition-colors hover:bg-foreground/[0.12] hover:text-foreground"
                      >
                        <PlusIcon className="size-3.5" aria-hidden />
                      </button>
                    )}
                  </div>
                )
              })}

              {visibleSkills.length === 0 && (
                <div className="flex flex-col gap-1.5 p-2">
                  <p className="px-1 text-badge text-subtle-foreground">
                    {trimmed ? `No skills matching “${trimmed}”` : "No skills in this workspace"}
                  </p>
                  {matchingWorkspaces.map((proj) => (
                    <button
                      key={proj.slug}
                      type="button"
                      onClick={() => {
                        selectProject(proj.slug)
                        setQuery("")
                      }}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-[5px] bg-foreground/[0.05] px-2.5 py-2 text-meta text-foreground hover:bg-foreground/[0.09]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <WorkspaceAvatar
                          name={proj.name}
                          icon={proj.icon}
                          color={proj.iconColor}
                          iconColor={proj.iconFgColor}
                          size="sm"
                        />
                        <span className="truncate">Switch to {proj.name}</span>
                      </span>
                      <CornerDownLeftIcon className="size-3 shrink-0 text-subtle-foreground" aria-hidden />
                    </button>
                  ))}
                  {trimmed && matchingWorkspaces.length === 0 && (
                    <button
                      type="button"
                      onClick={() => navigate(`/workspaces/new?q=${encodeURIComponent(trimmed)}`)}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-[5px] bg-foreground/[0.05] px-2.5 py-2 text-meta text-foreground hover:bg-foreground/[0.09]"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <PlusIcon className="size-3.5 shrink-0" aria-hidden />
                        <span className="truncate">Add workspace “{trimmed}”…</span>
                      </span>
                      <CornerDownLeftIcon className="size-3 shrink-0 text-subtle-foreground" aria-hidden />
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {showTasksCol && (
          <section
            aria-label="Tasks"
            data-slot="launcher-tasks-column"
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
          >
            <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-4">
              {!isWide ? (
                <button
                  type="button"
                  onClick={() => setNarrowPane("skills")}
                  className="-ml-1 inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-meta font-medium text-foreground"
                >
                  <ArrowLeftIcon className="size-3.5 text-muted-foreground" aria-hidden />
                  <span className="truncate">{activeEntry?.title ?? "Skills"}</span>
                </button>
              ) : (
                <span className="truncate text-badge font-medium text-muted-foreground">
                  {activeEntry?.title ?? "Tasks"}
                </span>
              )}
              {activeEntry && (
                <span className="shrink-0 font-mono text-badge text-subtle-foreground tabular-nums">
                  {activeEntry.hasUi ? `${stashedTasks.length} stashed` : "promptware"}
                </span>
              )}
            </div>

            <div data-slot="tab-stash" className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-3">
              {activeEntry ? (
                <>
                  {activeEntry.hasUi && (
                    <button
                      type="button"
                      aria-label={`New ${activeEntry.skill} tab`}
                      aria-busy={isOpeningActive || undefined}
                      data-action="new-tab"
                      disabled={isOpeningActive}
                      onClick={() => launchNew(activeEntry)}
                      className={cn(
                        "mb-1 flex h-9 w-full shrink-0 cursor-pointer items-center justify-between gap-2 rounded-[5px] border border-dashed border-foreground/20 bg-foreground/[0.035] px-3 text-body font-medium text-foreground transition-colors outline-none hover:border-foreground/35 hover:bg-foreground/[0.08] focus-visible:ring-2 focus-visible:ring-ring",
                        isOpeningActive && "baba-shimmer pointer-events-none text-muted-foreground",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <PlusIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="truncate">New {activeEntry.title} task</span>
                      </span>
                      <kbd className="rounded border border-border-subtle bg-sidebar px-1.5 py-0.5 font-mono text-[10px] font-normal text-subtle-foreground">
                        ↵
                      </kbd>
                    </button>
                  )}

                  {stashedTasks.length > 0 ? (
                    <div className="flex flex-col">
                      {stashedTasks.map((tab) => (
                        <TabPill
                          key={tab.taskId}
                          tab={tab}
                          variant="row"
                          meta={tab.gen > 0 ? `g${tab.gen}` : undefined}
                          onSelect={(taskId) => popStashed(activeEntry, taskId)}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="px-2 py-6 text-center text-meta text-subtle-foreground">
                      {activeEntry.hasUi
                        ? activeEntry.openTabs.length > 0
                          ? `${activeEntry.openTabs.length} ${activeEntry.openTabs.length === 1 ? "task" : "tasks"} live in taskbar`
                          : "No stashed tasks yet."
                        : "Promptware-only skill — inspect instructions or settings below."}
                    </div>
                  )}

                  {activeEntry.hasUi && stashedTasks.length > 0 && activeEntry.openTabs.length > 0 && (
                    <div className="mt-1 border-t border-border-subtle px-2 pt-2 font-mono text-badge text-subtle-foreground">
                      {activeEntry.openTabs.length} live in taskbar ↓
                    </div>
                  )}
                </>
              ) : (
                <div className="px-2 py-6 text-center text-meta text-subtle-foreground">
                  Select a skill to launch or resume tasks.
                </div>
              )}
            </div>

            {/* Skill-level inspection shortcuts — seamlessly transition inside the same StudioModal */}
            {activeEntry && (
              <footer className="flex h-9 shrink-0 items-center gap-1 border-t border-border-subtle bg-sidebar/40 px-2.5">
                {activeEntry.promptware && (
                  <button
                    type="button"
                    data-action="promptware"
                    onClick={() => navigate(activeEntry.promptware!.at)}
                    className="inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-[4px] px-2 text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground"
                  >
                    <FileTextIcon className="size-3.5" aria-hidden />
                    <span>Promptware</span>
                  </button>
                )}
                {activeEntry.hasBaba && (
                  <button
                    type="button"
                    data-action="audit"
                    onClick={() => navigate(`${activeBase}/audit`)}
                    className="inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-[4px] px-2 text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground"
                  >
                    <ActivityIcon className="size-3.5" aria-hidden />
                    <span>Audit</span>
                  </button>
                )}
                <button
                  type="button"
                  data-action="settings"
                  onClick={() => navigate(`${activeBase}/settings`)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-[4px] px-2 text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground"
                >
                  <Settings2Icon className="size-3.5" aria-hidden />
                  <span>Settings</span>
                </button>
              </footer>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
