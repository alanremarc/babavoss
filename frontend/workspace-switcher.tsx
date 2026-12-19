// Workspace list for the home tab's sidebar: one row per workspace and worktree, with Audit and Settings on the row

import { useState } from "react"
import {
  ActivityIcon,
  CopyIcon,
  CornerDownRightIcon,
  PlusIcon,
  Settings2Icon,
  Trash2Icon,
} from "lucide-react"
import {
  Button,
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "babavoss/ui"
import type { ApiProjectSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { ProjectPicker } from "./project-picker.tsx"
import { WorkspaceAvatar } from "./workspace-icon.tsx"

function cleanWorkspaceName(name: string): string {
  return name.replace(/\s*\(worktree\)\s*$/i, "").trim() || name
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

/** The babavoss mark: two discs side by side. */
export function BabavossLogo({ className }: { readonly className?: string }) {
  return (
    <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden className={className}>
      <circle cx="23" cy="50" r="17" />
      <circle cx="77" cy="50" r="17" />
    </svg>
  )
}

const ROW =
  "group/row relative flex h-7 shrink-0 items-center pl-3 text-meta transition-colors hover:bg-foreground/[0.05]"
const ROW_ACTIVE =
  "bg-foreground/[0.08] hover:bg-foreground/[0.08] before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-foreground/70"

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`

/**
 * Home-tab sidebar: the workspace picker as a standing, edge-to-edge list. The whole row switches workspace; its Audit
 * and Settings buttons (shown on hover, and while that view is open) open the workspace-wide views.
 */
export function WorkspaceList({ view }: { readonly view: "skills" | "audit" | "settings" }) {
  const { projects, tasks, unreadTasks, activeProject, settings, pendingPermissions, selectProject, removeProject, navigate } =
    useStudio()
  const { topLevelProjects, worktreesByParent } = useWorkspaceTree()
  const [pickerOpen, setPickerOpen] = useState(false)

  const go = (slug: string, to: string) => {
    selectProject(slug)
    navigate(to)
  }

  const renderRow = (proj: ApiProjectSummary, nestedWorktree: boolean) => {
    const selected = activeProject?.slug === proj.slug
    // A worktree whose repository is not registered would otherwise show its directory hash: name it by its repository.
    const orphanWorktree = !nestedWorktree && proj.isWorktree && proj.repoRoot
    const label = nestedWorktree
      ? proj.branch || cleanWorkspaceName(proj.name)
      : orphanWorktree
        ? proj.repoRoot?.split("/").filter(Boolean).pop() || cleanWorkspaceName(proj.name)
        : proj.name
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
            "relative z-10 h-7 w-7 shrink-0 rounded-none border-0 text-muted-foreground hover:bg-foreground/[0.1] hover:text-foreground",
            on && "bg-foreground/[0.1] text-foreground",
            !pinned && "hidden group-hover/row:inline-flex group-focus-within/row:inline-flex",
          )}
        >
          {id === "audit" ? <ActivityIcon className="size-3.5" aria-hidden /> : <Settings2Icon className="size-3.5" aria-hidden />}
          {id === "settings" && alert && (
            <span aria-hidden className="absolute top-1 right-1 size-1.5 animate-pulse rounded-full bg-destructive" />
          )}
        </Button>
      )
    }

    return (
      <ContextMenu key={proj.slug}>
        <ContextMenuTrigger asChild>
          <div
            data-slot="workspace-row"
            data-workspace={proj.slug}
            data-state={selected ? "active" : "idle"}
            className={cn(ROW, selected && ROW_ACTIVE, nestedWorktree && "pl-6")}
          >
            <button
              type="button"
              aria-current={selected && view === "skills" ? "page" : undefined}
              title={hint}
              onClick={() => go(proj.slug, "/")}
              // The `after` layer stretches the hit area over the whole row; only the action buttons sit above it.
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 self-stretch pr-2 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
            >
              {nestedWorktree ? (
                <CornerDownRightIcon className="size-3 shrink-0 text-muted-foreground/70" aria-hidden />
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
            {action("audit")}
            {action("settings")}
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
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {topLevelProjects.map((proj) => (
          <div key={proj.slug} className="flex shrink-0 flex-col">
            {renderRow(proj, false)}
            {(worktreesByParent.get(proj.slug) ?? []).map((wt) => renderRow(wt, true))}
          </div>
        ))}
      </div>

      {/* Pinned under the list so it stays reachable however many workspaces there are. */}
      <button
        type="button"
        data-slot="add-workspace"
        onClick={() => setPickerOpen(true)}
        className={cn(
          ROW,
          "w-full cursor-pointer gap-2 border-t border-border-subtle text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        )}
      >
        <span aria-hidden className="grid size-4 shrink-0 place-items-center">
          <PlusIcon className="size-3.5" />
        </span>
        Add workspace…
      </button>

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-xl p-4">
          <DialogHeader>
            <DialogTitle className="text-body font-semibold">Add workspace</DialogTitle>
          </DialogHeader>
          <ProjectPicker
            existingProjects={projects}
            autoFocus
            canClose
            onSelectExisting={(proj) => {
              go(proj.slug, "/")
              setPickerOpen(false)
            }}
            onAdded={(created) => {
              go(created.slug, "/")
              setPickerOpen(false)
            }}
            onClose={() => setPickerOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}
