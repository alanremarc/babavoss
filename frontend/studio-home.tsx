// Studio home: the launcher. Starts any program of any workspace from a tile, its name, or the search field

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  ActivityIcon,
  CopyIcon,
  FileTextIcon,
  PinIcon,
  PinOffIcon,
  PlayIcon,
  PlusIcon,
  Settings2Icon,
  Trash2Icon,
} from "lucide-react"
import {
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "babavoss/ui"
import type { ApiProjectSummary, ApiTaskSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import {
  buildCatalog,
  keyOf,
  latestTasks,
  type LaunchTarget,
  pinnedTargets,
  placeLabel,
  searchTargets,
  suggestTargets,
  targetKey,
  togglePin,
} from "./launcher.ts"
import { ProjectPicker } from "./project-picker.tsx"
import { RING } from "./skills/parts.tsx"
import { cleanTabTitle, TabAvatar } from "./tab-pill.tsx"

interface LaunchActions {
  readonly latest: ReadonlyMap<string, ApiTaskSummary>
  readonly pinnedKeys: ReadonlySet<string>
  readonly startingKey: string | null
  readonly launch: (target: LaunchTarget, fresh?: boolean) => void
  readonly toggle: (target: LaunchTarget) => void
  readonly showSkill: (target: LaunchTarget) => void
}

/** Names the task a click continues, unless its title only repeats the program ("Explorer (0 explorations)"). */
function continuesTitle(task: ApiTaskSummary | undefined): string {
  const title = task ? cleanTabTitle(task) : ""

  return !task || title === task.taskId || title.toLowerCase().startsWith(task.skill.toLowerCase()) ? "" : title
}

function LaunchMenu({
  target,
  actions,
  children,
}: {
  readonly target: LaunchTarget
  readonly actions: LaunchActions
  readonly children: ReactNode
}) {
  const key = keyOf(target)
  const pinned = actions.pinnedKeys.has(key)

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-44">
        {actions.latest.has(key) && (
          <ContextMenuItem onSelect={() => actions.launch(target)}>
            <PlayIcon aria-hidden />
            Continue latest
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={() => actions.launch(target, true)}>
          <PlusIcon aria-hidden />
          Start new
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => actions.toggle(target)}>
          {pinned ? <PinOffIcon aria-hidden /> : <PinIcon aria-hidden />}
          {pinned ? "Unpin" : "Pin"}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => actions.showSkill(target)}>
          <FileTextIcon aria-hidden />
          Show skill
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

function IconAction({
  label,
  onClick,
  children,
}: {
  readonly label: string
  readonly onClick: () => void
  readonly children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "relative z-10 grid size-6 shrink-0 cursor-pointer place-items-center rounded-[4px] text-muted-foreground transition-colors hover:bg-foreground/[0.08] hover:text-foreground [&_svg]:size-3.5",
        RING,
      )}
    >
      {children}
    </button>
  )
}

/** `Start new` and `Pin`, revealed while the tile or row around them is hovered or focused. */
function HoverActions({ target, actions }: { readonly target: LaunchTarget; readonly actions: LaunchActions }) {
  const key = keyOf(target)
  const pinned = actions.pinnedKeys.has(key)

  return (
    <span className="flex shrink-0 opacity-0 transition-opacity group-focus-within/launch:opacity-100 group-hover/launch:opacity-100 pointer-coarse:opacity-100">
      <IconAction label={`${pinned ? "Unpin" : "Pin"} ${target.skill}`} onClick={() => actions.toggle(target)}>
        {pinned ? <PinOffIcon aria-hidden /> : <PinIcon aria-hidden />}
      </IconAction>
      {actions.latest.has(key) && (
        <IconAction label={`Start new ${target.skill}`} onClick={() => actions.launch(target, true)}>
          <PlusIcon aria-hidden />
        </IconAction>
      )}
    </span>
  )
}

function Tile({ target, actions }: { readonly target: LaunchTarget; readonly actions: LaunchActions }) {
  const key = keyOf(target)
  const pinned = actions.pinnedKeys.has(key)
  const place = placeLabel(target.project)
  const title = continuesTitle(actions.latest.get(key))

  return (
    <LaunchMenu target={target} actions={actions}>
      <div
        data-slot="launcher-tile"
        data-pinned={pinned}
        data-launch={`${target.skill}@${target.project.slug}`}
        className={cn(
          "group/launch relative flex min-w-0 items-center rounded-lg border bg-background transition-colors hover:border-border hover:bg-foreground/[0.04]",
          pinned ? "border-border" : "border-dashed border-border-subtle",
          actions.startingKey === key && "baba-shimmer pointer-events-none",
        )}
      >
        <button
          type="button"
          title={title ? `${target.skill} · ${place} · ${title}` : `${target.skill} · ${place}`}
          onClick={() => actions.launch(target)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-3 pl-3 text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
        >
          <TabAvatar taskId={key} muted={!pinned} className="size-7 rounded-[5px]" />
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-body font-medium text-foreground">{target.skill}</span>
            <span className="truncate text-meta text-muted-foreground">{title ? `${place} · ${title}` : place}</span>
          </span>
        </button>
        <span className="absolute right-1.5 rounded-[5px] bg-background">
          <HoverActions target={target} actions={actions} />
        </span>
      </div>
    </LaunchMenu>
  )
}

const CHIP =
  "cursor-pointer rounded-[5px] px-2 py-1 text-body text-foreground/85 transition-colors hover:bg-foreground/[0.06] hover:text-foreground"

function ProgramButton({
  target,
  label,
  actions,
  className,
}: {
  readonly target: LaunchTarget
  readonly label: string
  readonly actions: LaunchActions
  readonly className?: string
}) {
  return (
    <LaunchMenu target={target} actions={actions}>
      <button
        type="button"
        data-slot="launcher-program"
        data-launch={`${target.skill}@${target.project.slug}`}
        onClick={() => actions.launch(target)}
        className={cn(CHIP, RING, actions.startingKey === keyOf(target) && "baba-shimmer pointer-events-none", className)}
      >
        {label}
      </button>
    </LaunchMenu>
  )
}

function WorkspaceLabel({ project, className }: { readonly project: ApiProjectSummary; readonly className?: string }) {
  const { selectProject, navigate, removeProject } = useStudio()
  const open = (to: string) => {
    selectProject(project.slug)
    navigate(to)
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <button
          type="button"
          data-slot="launcher-workspace"
          data-workspace={project.slug}
          title={project.displayPath ?? project.path}
          onClick={() => open("/skills")}
          className={cn(
            "max-w-full cursor-pointer truncate rounded-[5px] text-left text-meta text-muted-foreground transition-colors hover:text-foreground",
            !project.exists && "line-through",
            RING,
            className,
          )}
        >
          {placeLabel(project)}
        </button>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-44">
        <ContextMenuItem onSelect={() => open("/skills")}>
          <FileTextIcon aria-hidden />
          Skills and tasks
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => open("/audit")}>
          <ActivityIcon aria-hidden />
          Audit
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => open("/settings")}>
          <Settings2Icon aria-hidden />
          Settings
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => void navigator.clipboard?.writeText(project.path)}>
          <CopyIcon aria-hidden />
          Copy path
        </ContextMenuItem>
        <ContextMenuItem variant="destructive" onSelect={() => void removeProject(project.slug)}>
          <Trash2Icon aria-hidden />
          Remove workspace
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

function Row({ label, children }: { readonly label: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-baseline gap-x-3 py-1 sm:grid-cols-[7.5rem_1fr]">
      <div className="min-w-0 truncate px-2 text-meta text-muted-foreground sm:px-0">{label}</div>
      <div className="flex min-w-0 flex-wrap gap-0.5">{children}</div>
    </div>
  )
}

/** `active` is true while home is in view with nothing over it; the search field takes the cursor then. */
export function StudioHome({ active }: { readonly active: boolean }) {
  const { projects, tasks, settings, selectProject, navigate, openSkillTask, updateSettings, notify } = useStudio()
  const [query, setQuery] = useState("")
  const [highlight, setHighlight] = useState(0)
  const [openShared, setOpenShared] = useState<string | null>(null)
  const [startingKey, setStartingKey] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const suggestedKeysRef = useRef<readonly string[]>([])

  const pins = settings.pins ?? []
  const catalog = useMemo(() => buildCatalog(projects), [projects])
  const latest = useMemo(() => latestTasks(tasks), [tasks])
  const pinned = pinnedTargets(catalog.targets, pins)
  const suggested = suggestTargets(catalog.targets, pinned, suggestedKeysRef.current)
  const results = searchTargets(catalog.targets, query, pins)
  const highlighted = Math.min(highlight, Math.max(0, results.length - 1))
  const searching = query.trim().length > 0

  useEffect(() => {
    suggestedKeysRef.current = suggested.map(keyOf)
  })

  useEffect(() => {
    if (!active) {
      return
    }
    const raf = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))

    return () => cancelAnimationFrame(raf)
  }, [active])

  if (projects.length === 0) {
    return (
      <div
        data-slot="studio-home"
        className="stable-gutter relative flex min-h-0 flex-1 justify-center overflow-y-auto bg-well px-6 pt-[14vh] pb-12"
      >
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

  const launch = (target: LaunchTarget, fresh = false) => {
    if (startingKey) {
      return
    }
    const key = keyOf(target)
    const task = fresh ? undefined : latest.get(key)
    setStartingKey(key)
    openSkillTask(target.skill, { projectSlug: target.project.slug, ...(task ? { taskId: task.taskId } : {}) })
      .then(() => {
        setQuery("")
        setOpenShared(null)
      })
      .catch((err: unknown) => notify(err instanceof Error ? err.message : `Could not open ${target.skill}`))
      .finally(() => setStartingKey(null))
  }

  const actions: LaunchActions = {
    latest,
    pinnedKeys: new Set(pins.map((pin) => targetKey(pin.skill, pin.projectDir))),
    startingKey,
    launch,
    toggle: (target) => {
      updateSettings({ pins: togglePin(pins, target) }, { layer: "user" }).catch(() => notify("Could not save the pin"))
    },
    showSkill: (target) => {
      selectProject(target.project.slug)
      navigate(`/skills/${encodeURIComponent(target.skill)}`)
    },
  }

  return (
    <div
      data-slot="studio-home"
      aria-label="Launcher"
      className="stable-gutter relative flex min-h-0 flex-1 justify-center overflow-y-auto bg-well px-6 pt-[12vh] pb-12 select-none"
    >
      <div className="flex w-full max-w-2xl flex-col gap-6 self-start">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Start a task"
          aria-expanded={searching}
          aria-controls="launcher-results"
          aria-activedescendant={searching && results.length > 0 ? `launcher-result-${highlighted}` : undefined}
          data-slot="launcher-search"
          placeholder="Start a task"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setHighlight(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) {
              return
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault()
              const step = e.key === "ArrowDown" ? 1 : -1
              setHighlight(Math.max(0, Math.min(results.length - 1, highlighted + step)))
            } else if (e.key === "Enter") {
              const target = results[highlighted]
              if (target) {
                launch(target)
              }
            } else if (e.key === "Escape") {
              setQuery("")
            }
          }}
          className="h-11 w-full rounded-lg border border-border bg-background px-3.5 text-title text-foreground outline-none placeholder:text-subtle-foreground focus-visible:border-ring select-text"
        />

        {searching ? (
          <div id="launcher-results" role="listbox" aria-label="Matching programs" className="flex flex-col">
            {results.map((target, i) => {
              const title = continuesTitle(latest.get(keyOf(target)))

              return (
                <LaunchMenu key={keyOf(target)} target={target} actions={actions}>
                  <div
                    id={`launcher-result-${i}`}
                    role="option"
                    aria-selected={i === highlighted}
                    data-slot="launcher-result"
                    data-launch={`${target.skill}@${target.project.slug}`}
                    onPointerMove={() => setHighlight(i)}
                    className={cn(
                      "group/launch relative flex h-10 items-center gap-2.5 rounded-md px-2.5",
                      i === highlighted && "bg-foreground/[0.07]",
                      startingKey === keyOf(target) && "baba-shimmer pointer-events-none",
                    )}
                  >
                    <TabAvatar taskId={keyOf(target)} className="size-5 rounded-[4px]" />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => launch(target)}
                      className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-2 text-left outline-none after:absolute after:inset-0"
                    >
                      <span className="shrink-0 text-body font-medium text-foreground">{target.skill}</span>
                      <span className="truncate text-meta text-muted-foreground">
                        {title ? `${placeLabel(target.project)} · ${title}` : placeLabel(target.project)}
                      </span>
                    </button>
                    <HoverActions target={target} actions={actions} />
                  </div>
                </LaunchMenu>
              )
            })}
            {results.length === 0 && (
              <p className="px-2.5 py-2 text-body text-muted-foreground">No program or workspace matches.</p>
            )}
          </div>
        ) : (
          <>
            {pinned.length + suggested.length > 0 && (
              <section aria-label="Pinned and frequent" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[...pinned, ...suggested].map((target) => (
                  <Tile key={keyOf(target)} target={target} actions={actions} />
                ))}
              </section>
            )}

            <section aria-label="Programs" className="flex flex-col">
              {catalog.rows.map((row) => (
                <Row key={row.project.slug} label={<WorkspaceLabel project={row.project} />}>
                  {row.programs.map((target) => (
                    <ProgramButton key={target.skill} target={target} label={target.skill} actions={actions} />
                  ))}
                </Row>
              ))}

              {catalog.shared.length > 0 && (
                <Row label="any workspace">
                  {catalog.shared.map(({ skill }) => (
                    <button
                      key={skill}
                      type="button"
                      data-slot="launcher-shared"
                      data-skill={skill}
                      aria-expanded={openShared === skill}
                      onClick={() => setOpenShared(openShared === skill ? null : skill)}
                      className={cn(CHIP, RING, openShared === skill && "bg-foreground/[0.1] text-foreground")}
                    >
                      {skill}
                    </button>
                  ))}
                  {catalog.shared
                    .filter(({ skill }) => skill === openShared)
                    .map(({ skill, places }) => (
                      <div
                        key={skill}
                        role="group"
                        aria-label={`Open ${skill} in`}
                        className="flex basis-full flex-wrap items-baseline gap-1 pt-1 pb-1.5"
                      >
                        <span className="px-2 text-meta text-muted-foreground">in</span>
                        {places.map((target) => (
                          <ProgramButton
                            key={target.project.slug}
                            target={target}
                            label={placeLabel(target.project)}
                            actions={actions}
                            className="border border-border-subtle bg-background"
                          />
                        ))}
                      </div>
                    ))}
                </Row>
              )}

              <Row label={catalog.rest.length > 0 ? "other workspaces" : "workspaces"}>
                {catalog.rest.map((project) => (
                  <WorkspaceLabel key={project.slug} project={project} className="px-2 py-1" />
                ))}
                <button
                  type="button"
                  data-slot="launcher-add-workspace"
                  onClick={() => navigate("/workspaces/new")}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-[5px] px-2 py-1 text-meta text-muted-foreground transition-colors hover:text-foreground",
                    RING,
                  )}
                >
                  <PlusIcon className="size-3" aria-hidden />
                  Add
                </button>
              </Row>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
