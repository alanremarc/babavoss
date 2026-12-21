// Workspace picker for the home shell context menu: auto-focused edge-to-edge filter, keyboard nav, worktrees, and Audit/Settings actions

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import {
  ActivityIcon,
  CopyIcon,
  CornerDownLeftIcon,
  CornerDownRightIcon,
  PlusIcon,
  SearchIcon,
  Settings2Icon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import {
  Button,
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "babavoss/ui"
import type { ApiProjectSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { WorkspaceAvatar } from "./workspace-icon.tsx"

export function cleanWorkspaceName(name: string): string {
  return name.replace(/\s*\(worktree\)\s*$/i, "").trim() || name
}

export function workspaceLabel(proj: ApiProjectSummary, nestedWorktree = false): string {
  const orphanWorktree = !nestedWorktree && proj.isWorktree && proj.repoRoot
  if (nestedWorktree) {
    return proj.branch || cleanWorkspaceName(proj.name)
  }
  if (orphanWorktree) {
    return proj.repoRoot?.split("/").filter(Boolean).pop() || cleanWorkspaceName(proj.name)
  }

  return proj.name
}

function matchesFilter(proj: ApiProjectSummary, label: string, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) {
    return true
  }
  const haystack = [label, proj.name, proj.branch ?? "", proj.displayPath ?? "", proj.path]
    .join(" ")
    .toLowerCase()

  return tokens.every((tok) => haystack.includes(tok))
}

/** Groups registered workspaces into top-level rows with their git worktrees nested below. */
function useWorkspaceTree() {
  const { projects } = useStudio()

  const parentByRepoRoot = new Map<string, ApiProjectSummary>()
  for (const proj of projects) {
    if (!proj.isWorktree && proj.repoRoot) {
      parentByRepoRoot.set(proj.repoRoot, proj)
    }
  }
  const worktreesByParent = new Map<string, ApiProjectSummary[]>()
  const topLevelProjects: ApiProjectSummary[] = []
  for (const proj of projects) {
    const parent = proj.isWorktree && proj.repoRoot ? parentByRepoRoot.get(proj.repoRoot) : undefined
    if (parent && parent.slug !== proj.slug) {
      const list = worktreesByParent.get(parent.slug) ?? []
      list.push(proj)
      worktreesByParent.set(parent.slug, list)
    } else {
      topLevelProjects.push(proj)
    }
  }

  return { topLevelProjects, worktreesByParent }
}

/** The babavoss mark: three horizontal dots in a slightly rounded square. */
export function BabavossLogo({ className }: { readonly className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <path
        fillRule="evenodd"
        d="M5 1H19A4 4 0 0 1 23 5V19A4 4 0 0 1 19 23H5A4 4 0 0 1 1 19V5A4 4 0 0 1 5 1ZM4.9 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0ZM10.4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0ZM15.9 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0Z"
      />
    </svg>
  )
}

const ROW =
  "group/row relative flex h-7 shrink-0 items-center pl-1.5 text-meta transition-colors hover:bg-foreground/[0.05]"
const ROW_ACTIVE =
  "bg-foreground/[0.08] hover:bg-foreground/[0.08]"

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`

interface FlatWorkspaceItem {
  readonly proj: ApiProjectSummary
  readonly nestedWorktree: boolean
  readonly label: string
}

/**
 * Home-tab sidebar: the workspace context menu with an auto-focused edge-to-edge filter and keyboard navigation.
 */
export function WorkspaceList({
  open = true,
  view,
  onPickWorkspace,
  onNavigateAction,
}: {
  readonly open?: boolean
  readonly view: "skills" | "audit" | "settings"
  readonly onPickWorkspace?: () => void
  readonly onNavigateAction?: () => void
}) {
  const { projects, tasks, unreadTasks, activeProject, settings, pendingPermissions, selectProject, removeProject, navigate } =
    useStudio()
  const { topLevelProjects, worktreesByParent } = useWorkspaceTree()
  const [query, setQuery] = useState("")
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  const [keyboardActive, setKeyboardActive] = useState(false)
  const filterRef = useRef<HTMLInputElement | null>(null)
  const rowRefs = useRef<Array<HTMLDivElement | null>>([])
  const wasOpenRef = useRef(false)

  const trimmedQuery = query.trim()

  const visibleItems = useMemo<readonly FlatWorkspaceItem[]>(() => {
    const out: FlatWorkspaceItem[] = []
    for (const proj of topLevelProjects) {
      const topLabel = workspaceLabel(proj, false)
      const topMatches = matchesFilter(proj, topLabel, trimmedQuery)
      const children = worktreesByParent.get(proj.slug) ?? []
      const matchedChildren = children.filter((wt) => matchesFilter(wt, workspaceLabel(wt, true), trimmedQuery))

      if (topMatches || matchedChildren.length > 0) {
        out.push({ proj, nestedWorktree: false, label: topLabel })
        const shownChildren = trimmedQuery && !topMatches ? matchedChildren : children
        for (const wt of shownChildren) {
          out.push({ proj: wt, nestedWorktree: true, label: workspaceLabel(wt, true) })
        }
      }
    }

    return out
  }, [topLevelProjects, worktreesByParent, trimmedQuery])

  // Auto-focus the filter input whenever the Start Menu opens.
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current
    wasOpenRef.current = open
    if (!justOpened) {
      return
    }
    const raf = requestAnimationFrame(() => {
      filterRef.current?.focus({ preventScroll: true })
    })

    return () => cancelAnimationFrame(raf)
  }, [open])

  // Keep highlight index clamped and aligned with active workspace (or first matching parent when filtering).
  useEffect(() => {
    if (visibleItems.length === 0) {
      setHighlightedIndex(0)

      return
    }
    if (!trimmedQuery) {
      const activeIdx = visibleItems.findIndex((item) => item.proj.slug === activeProject?.slug)
      setHighlightedIndex(activeIdx >= 0 ? activeIdx : 0)

      return
    }
    const firstParent = visibleItems.findIndex((item) => !item.nestedWorktree)
    setHighlightedIndex(firstParent >= 0 ? firstParent : 0)
  }, [trimmedQuery, visibleItems.length, activeProject?.slug])

  useEffect(() => {
    if (!keyboardActive) {
      return
    }
    rowRefs.current[highlightedIndex]?.scrollIntoView({ block: "nearest" })
  }, [highlightedIndex, keyboardActive])

  const pickWorkspace = (slug: string) => {
    selectProject(slug)
    onPickWorkspace?.()
  }

  const go = (slug: string, to: string) => {
    selectProject(slug)
    navigate(to)
    onNavigateAction?.()
  }

  const openNewWorkspace = (seed = "") => {
    const q = seed.trim()
    setQuery("")
    navigate(q ? `/workspaces/new?q=${encodeURIComponent(q)}` : "/workspaces/new")
    onNavigateAction?.()
  }

  const handleFilterKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || (e.ctrlKey && e.key.toLowerCase() === "n")) {
      if (visibleItems.length === 0) {
        return
      }
      e.preventDefault()
      setKeyboardActive(true)
      setHighlightedIndex((i) => (i + 1) % visibleItems.length)

      return
    }
    if (e.key === "ArrowUp" || (e.ctrlKey && e.key.toLowerCase() === "p")) {
      if (visibleItems.length === 0) {
        return
      }
      e.preventDefault()
      setKeyboardActive(true)
      setHighlightedIndex((i) => (i - 1 + visibleItems.length) % visibleItems.length)

      return
    }
    if (e.key === "Enter") {
      e.preventDefault()
      const target = visibleItems[highlightedIndex]
      if (target) {
        pickWorkspace(target.proj.slug)
        if (trimmedQuery) {
          setQuery("")
        }
      } else {
        openNewWorkspace(trimmedQuery)
      }

      return
    }
    if (e.key === "Escape" && query) {
      e.preventDefault()
      e.stopPropagation()
      setQuery("")
      setKeyboardActive(false)
    }
  }

  const renderRow = (item: FlatWorkspaceItem, index: number) => {
    const { proj, nestedWorktree, label } = item
    const selected = activeProject?.slug === proj.slug
    const highlighted = (keyboardActive || Boolean(trimmedQuery)) && index === highlightedIndex
    const alert = selected && pendingPermissions.length > 0
    const unread = tasks.some((p) => p.projectDir === proj.path && unreadTasks.has(p.taskId))
    const missing = !proj.exists
    const hint = [
      proj.displayPath ?? proj.path,
      missing ? "folder is missing" : "",
      proj.openTasks > 0 ? `${plural(proj.openTasks, "open tab")}` : "",
      proj.savedTasks > 0 ? `${proj.savedTasks} saved` : "",
    ]
      .filter(Boolean)
      .join(" · ")

    const action = (id: "audit" | "settings") => {
      const on = selected && view === id
      const name = id === "audit" ? "Audit" : "Settings"
      const pinned = on || (id === "settings" && alert)

      return (
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          tip={`${name} · ${label}`}
          aria-label={`${name} for ${label}`}
          aria-pressed={on}
          data-action={id}
          onClick={() => go(proj.slug, `/${id}`)}
          className={cn(
            "relative z-10 size-5 shrink-0 rounded-[3px] border-0 text-muted-foreground hover:bg-foreground/[0.1] hover:text-foreground",
            on && "bg-foreground/[0.1] text-foreground",
            !pinned && "hidden group-hover/row:inline-flex group-focus-within/row:inline-flex",
          )}
        >
          {id === "audit" ? <ActivityIcon className="size-3" aria-hidden /> : <Settings2Icon className="size-3" aria-hidden />}
          {id === "settings" && alert && (
            <span aria-hidden className="absolute top-0.5 right-0.5 size-1.5 animate-pulse rounded-full bg-destructive" />
          )}
        </Button>
      )
    }

    return (
      <ContextMenu key={proj.slug}>
        <ContextMenuTrigger asChild>
          <div
            ref={(el) => {
              rowRefs.current[index] = el
            }}
            data-slot="workspace-row"
            data-workspace={proj.slug}
            data-state={selected ? "active" : highlighted ? "highlighted" : "idle"}
            onPointerMove={() => {
              if (keyboardActive) {
                setKeyboardActive(false)
              }
              if (highlightedIndex !== index) {
                setHighlightedIndex(index)
              }
            }}
            className={cn(
              ROW,
              selected && ROW_ACTIVE,
              !selected && highlighted && "bg-foreground/[0.06]",
              nestedWorktree && "pl-5",
            )}
          >
            <button
              type="button"
              aria-current={selected && view === "skills" ? "page" : undefined}
              title={hint}
              onClick={() => {
                pickWorkspace(proj.slug)
                if (trimmedQuery) {
                  setQuery("")
                }
              }}
              // The `after` layer stretches the hit area over the whole row; only the action buttons sit above it.
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 self-stretch pr-2 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
            >
              {nestedWorktree ? (
                <span aria-hidden className="grid size-4 shrink-0 place-items-center">
                  <CornerDownRightIcon className="size-3 text-muted-foreground/70" />
                </span>
              ) : (
                <WorkspaceAvatar
                  name={label}
                  icon={selected ? settings.workspaceIcon ?? proj.icon : proj.icon}
                  color={selected ? settings.workspaceColor ?? proj.iconColor : proj.iconColor}
                  iconColor={selected ? settings.workspaceIconColor ?? proj.iconFgColor : proj.iconFgColor}
                  size="sm"
                />
              )}
              <span
                className={cn(
                  "min-w-0 shrink-0 truncate",
                  nestedWorktree ? "max-w-full shrink font-mono" : "max-w-36 max-md:max-w-24",
                  missing
                    ? "text-muted-foreground line-through"
                    : selected
                      ? "font-medium text-foreground"
                      : "text-foreground/80",
                )}
              >
                {label}
              </span>
              {proj.isGit && !nestedWorktree && proj.branch && (
                <span className="min-w-0 flex-1 truncate font-mono text-badge text-subtle-foreground">{proj.branch}</span>
              )}
              {(unread || proj.openTasks > 0) && (
                <span
                  className={cn(
                    "ml-auto inline-flex shrink-0 items-center gap-1 font-mono text-badge tabular-nums group-hover/row:hidden group-focus-within/row:hidden",
                    unread ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {unread && <span aria-hidden className="size-1.5 rounded-full bg-primary" />}
                  {proj.openTasks > 0 && proj.openTasks}
                </span>
              )}
            </button>
            <div className="relative z-10 flex shrink-0 items-center gap-0.5 pr-1">
              {action("audit")}
              {action("settings")}
            </div>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="min-w-44">
          <ContextMenuItem
            onSelect={() => {
              void navigator.clipboard?.writeText(proj.path)
            }}
          >
            <CopyIcon aria-hidden />
            Copy path
          </ContextMenuItem>
          <ContextMenuItem variant="destructive" onSelect={() => void removeProject(proj.slug)}>
            <Trash2Icon aria-hidden />
            Remove workspace
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    )
  }

  return (
    <>
      <div
        data-slot="column-header"
        className="flex h-7 shrink-0 items-center justify-between border-b border-border-subtle bg-sidebar px-2"
      >
        <span className="text-meta font-medium text-muted-foreground">Workspaces</span>
        <span className="font-mono text-badge text-subtle-foreground tabular-nums">
          {trimmedQuery ? `${visibleItems.length}/${projects.length}` : projects.length}
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {visibleItems.length > 0 ? (
          visibleItems.map((item, idx) => renderRow(item, idx))
        ) : (
          <div className="flex flex-col">
            <div className="px-2 py-2 text-badge text-subtle-foreground">
              No workspace matching <span className="text-muted-foreground">“{trimmedQuery}”</span>
            </div>
            <button
              type="button"
              data-slot="add-workspace-empty"
              onClick={() => openNewWorkspace(trimmedQuery)}
              className={cn(
                ROW,
                "w-full cursor-pointer justify-between bg-foreground/[0.06] pr-2 text-foreground outline-none hover:bg-foreground/[0.09] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              )}
            >
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span aria-hidden className="grid size-4 shrink-0 place-items-center">
                  <PlusIcon className="size-3.5" />
                </span>
                <span className="truncate">Add workspace…</span>
              </span>
              <CornerDownLeftIcon className="size-3 shrink-0 text-subtle-foreground" aria-hidden />
            </button>
          </div>
        )}
      </div>

      {/* Edge-to-edge filter bar + add workspace button pinned directly above the bottom task bar. */}
      <div className="flex h-7 shrink-0 items-center border-t border-border-subtle pl-1.5">
        <span aria-hidden className="mr-1.5 grid size-4 shrink-0 place-items-center text-subtle-foreground">
          <SearchIcon className="size-3" />
        </span>
        <input
          ref={filterRef}
          type="text"
          value={query}
          aria-label="Filter workspaces"
          placeholder="Filter workspaces…"
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value)
            setKeyboardActive(true)
          }}
          onKeyDown={handleFilterKeyDown}
          className="min-w-0 flex-1 bg-transparent text-meta text-foreground placeholder:text-subtle-foreground outline-none"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear filter"
            onClick={() => {
              setQuery("")
              setKeyboardActive(false)
              filterRef.current?.focus()
            }}
            className="grid h-7 w-6 shrink-0 cursor-pointer place-items-center text-subtle-foreground hover:text-foreground"
          >
            <XIcon className="size-3" aria-hidden />
          </button>
        )}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          tip="New workspace…"
          aria-label="New workspace"
          data-slot="add-workspace"
          onClick={() => openNewWorkspace(trimmedQuery)}
          className="h-7 w-7 shrink-0 rounded-none border-0 border-l border-border-subtle text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground"
        >
          <PlusIcon className="size-3.5" aria-hidden />
        </Button>
      </div>
    </>
  )
}
