// Top-of-rail Home avatar button and top-left Studio header workspace dropdown picker

import { useState } from "react"
import {
  CheckIcon,
  ChevronsUpDownIcon,
  CornerDownRightIcon,
  EyeIcon,
  GitBranchIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react"
import {
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Header,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "babavoss/ui"
import { useStudio } from "./context.tsx"
import { ProjectPicker } from "./project-picker.tsx"
import { RING } from "./skills/parts.tsx"
import { WorkspaceAvatar } from "./workspace-icon.tsx"

function cleanWorkspaceName(name: string): string {
  return name.replace(/\s*\(worktree\)\s*$/i, "").trim() || name
}

function useWorkspaceDisplay() {
  const { projects, activeProject } = useStudio()

  const parentByRepoRoot = new Map<string, (typeof projects)[number]>()
  for (const proj of projects) {
    if (!proj.isWorktree && proj.repoRoot) {
      parentByRepoRoot.set(proj.repoRoot, proj)
    }
  }
  const worktreesByParent = new Map<string, Array<(typeof projects)[number]>>()
  const topLevelProjects: Array<(typeof projects)[number]> = []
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

  const activeParent =
    activeProject?.isWorktree && activeProject.repoRoot ? parentByRepoRoot.get(activeProject.repoRoot) : undefined
  const activeBaseName = activeProject
    ? activeParent?.name ?? cleanWorkspaceName(activeProject.name)
    : "Workspaces"
  const activeLabel = activeProject
    ? activeProject.isWorktree && activeProject.branch
      ? `${activeBaseName} · ${activeProject.branch}`
      : activeProject.name
    : "Workspaces"

  return { topLevelProjects, worktreesByParent, activeLabel }
}

/** Top-of-rail avatar acting strictly as the Home (`/`) button. */
export function WorkspaceRailHomeButton({
  active,
  side,
  onSelect,
}: {
  readonly active: boolean
  readonly side: "left" | "right"
  readonly onSelect: () => void
}) {
  const { activeProject, settings, pendingPermissions } = useStudio()
  const { activeLabel } = useWorkspaceDisplay()
  const tipSide = side === "right" ? "left" : "right"
  const hasCustomBg = Boolean(activeProject && settings.workspaceColor)

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={`Home (${activeLabel})`}
          aria-current={active ? "page" : undefined}
          data-active={active || undefined}
          data-slot="rail-home-button"
          onClick={onSelect}
          className={cn(
            "relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition-[opacity,filter]",
            active ? "opacity-100 grayscale-0" : "opacity-55 grayscale hover:opacity-100 hover:grayscale-0",
            hasCustomBg ? "hover:brightness-110" : "text-foreground",
            RING,
          )}
        >
          {activeProject ? (
            <WorkspaceAvatar
              name={activeProject.name}
              icon={settings.workspaceIcon}
              color={settings.workspaceColor}
              iconColor={settings.workspaceIconColor}
              size="fill"
            />
          ) : (
            <EyeIcon className="size-3.5" aria-hidden />
          )}
          {pendingPermissions.length > 0 && (
            <span
              aria-hidden
              className="pointer-events-none absolute top-0 right-0 size-2 rounded-full bg-destructive ring-2 ring-sidebar"
            />
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent side={tipSide}>{activeLabel}</TooltipContent>
    </Tooltip>
  )
}

/** Top-left Studio header workspace picker dropdown + stable root workspace breadcrumb. */
export function WorkspaceHeaderPicker() {
  const { projects, activeProject, settings, selectProject, removeProject, navigate } = useStudio()
  const { topLevelProjects, worktreesByParent, activeLabel } = useWorkspaceDisplay()
  const [pickerOpen, setPickerOpen] = useState(false)

  const renderWorkspaceItem = (proj: (typeof projects)[number], nestedWorktree: boolean) => {
    const selected = activeProject?.slug === proj.slug
    const label = nestedWorktree
      ? proj.branch || cleanWorkspaceName(proj.name)
      : proj.isWorktree
        ? cleanWorkspaceName(proj.name)
        : proj.name

    return (
      <DropdownMenuItem
        key={proj.slug}
        onSelect={() => {
          selectProject(proj.slug)
          navigate("/")
        }}
        className={cn("group gap-2", nestedWorktree && "pl-7")}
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
        <span className={cn("min-w-0 flex-1 truncate", nestedWorktree && "font-mono text-meta")}>
          {label}
        </span>
        {selected && <CheckIcon className="size-3 shrink-0 text-primary" aria-hidden />}
        {proj.isGit && !nestedWorktree && (
          <span
            title={proj.branch ? `Git · ${proj.branch}` : "Git repository"}
            className="inline-flex shrink-0 items-center gap-1 font-mono text-badge text-subtle-foreground"
          >
            {proj.branch && <span className="max-w-20 truncate">{proj.branch}</span>}
            <GitBranchIcon className="size-3 shrink-0" aria-hidden />
          </span>
        )}
        <button
          type="button"
          aria-label={`Remove ${proj.name}`}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            void removeProject(proj.slug)
          }}
          className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100"
        >
          <Trash2Icon className="size-3" aria-hidden />
        </button>
      </DropdownMenuItem>
    )
  }

  return (
    <>
      <div className="inline-flex min-w-0 shrink-0 items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Switch workspace"
              title="Switch workspace"
              className={cn(
                "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground data-[state=open]:bg-foreground/[0.08] data-[state=open]:text-foreground",
                RING,
              )}
            >
              <ChevronsUpDownIcon aria-hidden className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={6} className="min-w-60">
            {topLevelProjects.map((proj) => {
              const children = worktreesByParent.get(proj.slug) ?? []

              return (
                <div key={proj.slug}>
                  {renderWorkspaceItem(proj, false)}
                  {children.map((wt) => renderWorkspaceItem(wt, true))}
                </div>
              )
            })}
            {projects.length > 0 && <DropdownMenuSeparator />}
            <DropdownMenuItem onSelect={() => setPickerOpen(true)} className="gap-2 text-muted-foreground">
              <PlusIcon className="size-3.5" aria-hidden />
              <span>Add workspace…</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Header.Crumb label={activeLabel} onClick={() => navigate("/")} />
      </div>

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
              selectProject(proj.slug)
              navigate("/")
              setPickerOpen(false)
            }}
            onAdded={(created) => {
              selectProject(created.slug)
              navigate("/")
              setPickerOpen(false)
            }}
            onClose={() => setPickerOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}
