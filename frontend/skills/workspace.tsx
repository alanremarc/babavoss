// Level 1 · Skills + Tasks columns (default `/` view): Col 2 lists skills, Col 3 lists the selected skill's vertical stack of tabs; H-stack on wide, depth stack on narrow

import { useContext, useEffect, useState } from "react"
import {
  ActivityIcon,
  ArrowLeftIcon,
  ChevronRightIcon,
  FileTextIcon,
  PlusIcon,
  RefreshCwIcon,
  ScanEyeIcon,
  Settings2Icon,
} from "lucide-react"
import { Button, cn, Content } from "babavoss/ui"
import { useShellMenuLayout } from "../babavoss-page.tsx"
import { useStudio } from "../context.tsx"
import { ProjectPicker } from "../project-picker.tsx"
import type { SkillEntry } from "../skill-entry.ts"
import { TabPill } from "../tab-pill.tsx"
import { CameFromContext, plural } from "./parts.tsx"

export function hurtNote(counts: { readonly warnings: number; readonly openWinces: number; readonly flagged: number }): string {
  return [
    counts.warnings > 0 ? plural(counts.warnings, "warning") : "",
    counts.openWinces > 0 ? plural(counts.openWinces, "wince") : "",
    counts.flagged > 0 ? `${counts.flagged} flagged` : "",
  ]
    .filter(Boolean)
    .join(" · ")
}

const ROW =
  "group/row relative flex h-7 shrink-0 items-center pl-1.5 text-meta transition-colors hover:bg-foreground/[0.05]"
const ROW_ACTIVE =
  "bg-foreground/[0.08] hover:bg-foreground/[0.08]"
const ACTION =
  "relative z-10 size-5 shrink-0 rounded-[3px] border-0 text-muted-foreground hover:bg-foreground/[0.1] hover:text-foreground"
const ON_HOVER = "hidden group-hover/row:inline-flex group-focus-within/row:inline-flex"

function SkillMenuItem({
  entry,
  selected,
  onSelect,
}: {
  readonly entry: SkillEntry
  readonly selected: boolean
  readonly onSelect: () => void
}) {
  const { navigate } = useStudio()
  const { closeMenu } = useShellMenuLayout()
  const cameFrom = useContext(CameFromContext)
  const pw = entry.promptware
  const hurts = pw?.status === "warn"
  const note = pw ? hurtNote(pw.counts) : ""
  const desc = pw
    ? pw.mapped
      ? pw.posture || pw.thesis || undefined
      : pw.draft
        ? "unbound draft"
        : "plain prose"
    : entry.description || undefined
  const base = `/skills/${encodeURIComponent(entry.skill)}`
  const stashedCount = entry.savedTabs.length

  return (
    <div
      data-slot="skill-row"
      data-skill={entry.skill}
      data-state={selected ? "active" : "idle"}
      className={cn(
        ROW,
        selected && ROW_ACTIVE,
        !selected && pw && cameFrom.has(pw.at) && "bg-foreground/[0.04]",
      )}
    >
      <button
        type="button"
        data-zoom-row={pw ? "" : undefined}
        data-route={pw?.at}
        disabled={!entry.hasUi && !pw}
        title={hurts && note ? note : desc || (pw ? undefined : "No SKILL.md for this skill")}
        onClick={() => {
          if (entry.hasUi) {
            onSelect()
          } else if (pw) {
            navigate(pw.at)
            closeMenu()
          }
        }}
        onDoubleClick={() => {
          if (pw) {
            navigate(pw.at)
            closeMenu()
          }
        }}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 self-stretch pr-2 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset disabled:cursor-default"
      >
        <span aria-hidden className="grid size-4 shrink-0 place-items-center">
          <span
            className={cn(
              "size-1.5 rounded-full",
              hurts
                ? "bg-warning"
                : entry.hasBaba
                  ? "bg-foreground/55"
                  : pw?.mapped
                    ? "bg-foreground/25"
                    : "bg-muted-foreground/20",
            )}
          />
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            selected || pw?.mapped || entry.hasBaba ? "font-medium text-foreground" : "text-foreground/75",
          )}
        >
          {entry.title}
          {hurts && <span className="sr-only"> — {note || "needs a look"}</span>}
        </span>
        {entry.hasUi && (
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 pr-1 font-mono text-badge text-subtle-foreground tabular-nums group-hover/row:hidden group-focus-within/row:hidden">
            {stashedCount > 0 && stashedCount}
            <ChevronRightIcon className="size-3 opacity-55" aria-hidden />
          </span>
        )}
      </button>

      <div className="relative z-10 flex shrink-0 items-center gap-0.5 pr-1">
        {pw && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            tip={`Promptware · ${entry.title}`}
            aria-label={`Promptware for ${entry.title}`}
            data-action="promptware"
            onClick={() => {
              navigate(pw.at)
              closeMenu()
            }}
            className={cn(ACTION, ON_HOVER)}
          >
            <FileTextIcon className="size-3" aria-hidden />
          </Button>
        )}
        {entry.hasBaba && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            tip={`Audit · ${entry.title}`}
            aria-label={`Audit for ${entry.title}`}
            data-action="audit"
            onClick={() => {
              navigate(`${base}/audit`)
              closeMenu()
            }}
            className={cn(ACTION, ON_HOVER)}
          >
            <ActivityIcon className="size-3" aria-hidden />
          </Button>
        )}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          tip={`Settings · ${entry.title}`}
          aria-label={`Settings for ${entry.title}`}
          data-action="settings"
          onClick={() => {
            navigate(`${base}/settings`)
            closeMenu()
          }}
          className={cn(ACTION, ON_HOVER)}
        >
          <Settings2Icon className="size-3" aria-hidden />
        </Button>
      </div>
    </div>
  )
}

function TasksColumn({
  entry,
  showBack,
  onBack,
}: {
  readonly entry: SkillEntry | null
  readonly showBack: boolean
  readonly onBack: () => void
}) {
  const { activeProject, navigate, openingSkills, openSkillTask } = useStudio()
  const { closeMenu } = useShellMenuLayout()
  const projectOpts = activeProject ? { projectSlug: activeProject.slug } : {}

  if (!entry) {
    return (
      <div
        data-slot="tasks-column"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
      >
        <div
          data-slot="column-header"
          className="flex h-7 shrink-0 items-center justify-between border-b border-border-subtle bg-background px-2"
        >
          <span className="text-meta font-medium text-muted-foreground">Tasks</span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="px-2 py-2 text-badge text-subtle-foreground">
            Select a runnable skill to view or start tasks
          </div>
        </div>
        <div className="h-7 shrink-0 border-t border-border-subtle" aria-hidden />
      </div>
    )
  }

  const isOpening = openingSkills.has(entry.skill)
  const openCount = entry.openTabs.length
  const stashedCount = entry.savedTabs.length
  const countParts = [
    stashedCount > 0 ? `${stashedCount} stashed` : "",
    openCount > 0 ? `${openCount} open` : "",
  ].filter(Boolean)

  return (
    <div data-slot="tasks-column" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <div
        data-slot="column-header"
        className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-background px-2"
      >
        {showBack ? (
          <button
            type="button"
            onClick={onBack}
            className="-ml-0.5 flex min-w-0 cursor-pointer items-center gap-1.5 text-meta text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span aria-hidden className="grid size-4 shrink-0 place-items-center">
              <ArrowLeftIcon className="size-3.5" />
            </span>
            <span className="truncate font-medium text-foreground">{entry.title}</span>
          </button>
        ) : (
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-meta font-medium text-muted-foreground">{entry.title}</span>
            {countParts.length > 0 && (
              <span className="shrink-0 font-mono text-badge text-subtle-foreground tabular-nums">
                {countParts.join(" · ")}
              </span>
            )}
          </div>
        )}
        {entry.promptware && (
          <button
            type="button"
            onClick={() => {
              navigate(entry.promptware!.at)
              closeMenu()
            }}
            className="shrink-0 cursor-pointer text-meta text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            Promptware
          </button>
        )}
      </div>

      <div data-slot="tab-stash" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {entry.savedTabs.map((tab) => {
          const meta = tab.gen > 0 ? `g${tab.gen}` : undefined

          return (
            <TabPill
              key={tab.taskId}
              tab={tab}
              variant="row"
              meta={meta}
              onSelect={(taskId) => {
                void openSkillTask(entry.skill, { taskId, ...projectOpts })
                closeMenu()
              }}
            />
          )
        })}

        {stashedCount === 0 && (
          <div className="px-2 py-2 text-badge text-subtle-foreground">
            {openCount > 0
              ? `${plural(openCount, "tab")} open in the task bar`
              : "No stashed tabs yet"}
          </div>
        )}
      </div>

      {/* Primary action pinned to the bottom bar baseline, aligned with Filter and Rescan. */}
      <button
        type="button"
        aria-label={`New ${entry.skill} tab`}
        aria-busy={isOpening || undefined}
        data-action="new-tab"
        disabled={isOpening}
        onClick={() => {
          void openSkillTask(entry.skill, projectOpts)
          closeMenu()
        }}
        className={cn(
          ROW,
          "w-full cursor-pointer gap-1.5 border-t border-border-subtle pr-2 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          isOpening && "baba-shimmer pointer-events-none text-muted-foreground",
        )}
      >
        <span aria-hidden className="grid size-4 shrink-0 place-items-center text-muted-foreground">
          <PlusIcon className="size-3.5" />
        </span>
        <span className="truncate">New {entry.title} task</span>
      </button>
    </div>
  )
}

export function WorkspaceLevel() {
  const { projects, activeProject, skillEntries, selectProject, refreshCore } = useStudio()
  const { isWide, openWorkspaces } = useShellMenuLayout()
  const [selectedSkill, setSelectedSkill] = useState<string | null>(null)
  const [narrowDepth, setNarrowDepth] = useState<"skills" | "tasks">("skills")

  // Keep a valid runnable skill selected for Col 3 whenever the workspace or skill list changes.
  useEffect(() => {
    const runnable = skillEntries.filter((e) => e.hasUi)
    if (runnable.length === 0) {
      setSelectedSkill(null)
      setNarrowDepth("skills")

      return
    }
    if (!selectedSkill || !runnable.some((e) => e.skill === selectedSkill)) {
      setSelectedSkill(runnable[0]!.skill)
    }
  }, [skillEntries, selectedSkill])

  // Reset narrow depth to skills when switching workspace.
  useEffect(() => {
    setNarrowDepth("skills")
  }, [activeProject?.slug])

  if (projects.length === 0) {
    return (
      <div className="stable-gutter flex min-h-0 flex-1 justify-center overflow-y-auto px-6 pt-[14vh] pb-12">
        <div className="w-full max-w-md self-start">
          <ProjectPicker
            existingProjects={projects}
            autoFocus
            canClose={false}
            onSelectExisting={(proj) => selectProject(proj.slug)}
            onAdded={(created) => selectProject(created.slug)}
            className="rounded-none border-0 bg-transparent"
          />
        </div>
      </div>
    )
  }

  if (skillEntries.length === 0) {
    return (
      <Content.Empty icon={<ScanEyeIcon />} title="No skills in this workspace">
        Add a SKILL.md under skills/ or .agents/skills/ — it appears here automatically.
      </Content.Empty>
    )
  }

  const activeEntry = skillEntries.find((e) => e.skill === selectedSkill && e.hasUi) ?? null
  const showSkillsCol = isWide || narrowDepth === "skills"
  const showTasksCol = isWide || narrowDepth === "tasks"

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-background">
      {showSkillsCol && (
        <section
          aria-label="Skills"
          data-slot="skills-column"
          className={cn(
            "flex min-h-0 flex-col overflow-hidden bg-background",
            isWide ? "w-52 shrink-0 border-r border-border-subtle lg:w-56" : "min-w-0 flex-1",
          )}
        >
          <div
            data-slot="column-header"
            className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-background px-2"
          >
            {!isWide ? (
              <button
                type="button"
                onClick={openWorkspaces}
                className="-ml-0.5 flex min-w-0 cursor-pointer items-center gap-1.5 text-meta text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span aria-hidden className="grid size-4 shrink-0 place-items-center">
                  <ArrowLeftIcon className="size-3.5" />
                </span>
                <span className="truncate font-medium text-foreground">
                  {activeProject?.name ?? "Workspaces"}
                </span>
              </button>
            ) : (
              <span className="text-meta font-medium text-muted-foreground">Skills</span>
            )}
            <span className="shrink-0 font-mono text-badge text-subtle-foreground tabular-nums">
              {skillEntries.length}
            </span>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {skillEntries.map((entry) => (
              <SkillMenuItem
                key={entry.skill}
                entry={entry}
                selected={entry.hasUi && entry.skill === activeEntry?.skill}
                onSelect={() => {
                  setSelectedSkill(entry.skill)
                  if (!isWide) {
                    setNarrowDepth("tasks")
                  }
                }}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => void refreshCore()}
            className={cn(
              ROW,
              "w-full cursor-pointer justify-between border-t border-border-subtle pr-2 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            )}
          >
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="grid size-4 shrink-0 place-items-center">
                <RefreshCwIcon className="size-3" />
              </span>
              Rescan skills
            </span>
          </button>
        </section>
      )}

      {showTasksCol && (
        <TasksColumn
          entry={activeEntry}
          showBack={!isWide}
          onBack={() => setNarrowDepth("skills")}
        />
      )}
    </div>
  )
}
