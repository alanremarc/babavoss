// Studio home: the workspaces, each opening the task launcher; a project picker when there are none

import {
  ActivityIcon,
  CopyIcon,
  FolderOpenIcon,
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
import { useStudio } from "./context.tsx"
import { ProjectPicker } from "./project-picker.tsx"
import { WorkspaceAvatar } from "./icons.tsx"
import { workspaceLabel } from "./workspace-switcher.tsx"

export function StudioHome({
  onOpenLauncher,
}: {
  readonly onOpenLauncher: (projectSlug?: string) => void
}) {
  const { projects, tasks, unreadTasks, activeProject, selectProject, removeProject, navigate } = useStudio()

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

  return (
    <div
      data-slot="studio-home"
      aria-label="Home"
      className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto bg-well px-6 py-10 select-none"
    >
      <div className="w-full max-w-lg">
        <section aria-label="Workspaces" data-slot="desktop-shortcuts" className="flex flex-col gap-2.5 px-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-badge font-medium text-subtle-foreground">Workspaces</span>
            <button
              type="button"
              data-slot="desktop-launcher-trigger"
              onClick={() => onOpenLauncher()}
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-[4px] border border-border-subtle bg-background/40 px-2 text-badge text-muted-foreground transition-colors outline-none hover:border-border hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Launch task</span>
              <kbd className="rounded border border-border-subtle bg-sidebar px-1 font-mono text-[9.5px] text-subtle-foreground">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {projects.map((proj) => {
              const isCurrent = proj.slug === activeProject?.slug
              const label = workspaceLabel(proj, proj.isWorktree)
              const liveCount = tasks.filter(
                (t) => t.projectDir === proj.path && (t.runtime !== "closed" || t.open),
              ).length
              const hasUnread = tasks.some((t) => t.projectDir === proj.path && unreadTasks.has(t.taskId))
              const sub = proj.isGit && proj.branch ? proj.branch : proj.displayPath ?? ""

              return (
                <ContextMenu key={proj.slug}>
                  <ContextMenuTrigger asChild>
                    <button
                      type="button"
                      data-slot="workspace-shortcut"
                      data-workspace={proj.slug}
                      title={proj.displayPath ?? proj.path}
                      onClick={() => {
                        selectProject(proj.slug)
                        onOpenLauncher(proj.slug)
                      }}
                      className={cn(
                        "group/tile flex cursor-pointer flex-col gap-2.5 rounded-[5px] border border-border-subtle bg-background/45 p-2.5 text-left transition-[background-color,border-color,transform] duration-150 outline-none hover:-translate-y-px hover:border-border hover:bg-background focus-visible:ring-2 focus-visible:ring-ring",
                        isCurrent && "border-foreground/15 bg-background/70",
                      )}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <WorkspaceAvatar name={label} className="size-6 rounded-[4px] text-[10px]" />
                        {(liveCount > 0 || hasUnread) && (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded bg-foreground/[0.06] px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
                              hasUnread ? "text-primary" : "text-muted-foreground",
                            )}
                          >
                            {hasUnread && <span aria-hidden className="size-1.5 rounded-full bg-primary" />}
                            {liveCount > 0 && liveCount}
                          </span>
                        )}
                      </div>
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span
                          className={cn(
                            "truncate text-meta font-medium text-foreground",
                            !proj.exists && "text-muted-foreground line-through",
                          )}
                        >
                          {label}
                        </span>
                        <span className="truncate font-mono text-[10px] text-subtle-foreground">
                          {sub || "\u00A0"}
                        </span>
                      </div>
                    </button>
                  </ContextMenuTrigger>
                  <ContextMenuContent className="min-w-44">
                    <ContextMenuItem
                      onSelect={() => {
                        selectProject(proj.slug)
                        onOpenLauncher(proj.slug)
                      }}
                    >
                      <FolderOpenIcon aria-hidden />
                      Open launcher
                    </ContextMenuItem>
                    <ContextMenuItem
                      onSelect={() => {
                        selectProject(proj.slug)
                        navigate("/audit")
                      }}
                    >
                      <ActivityIcon aria-hidden />
                      Audit
                    </ContextMenuItem>
                    <ContextMenuItem
                      onSelect={() => {
                        selectProject(proj.slug)
                        navigate("/settings")
                      }}
                    >
                      <Settings2Icon aria-hidden />
                      Settings
                    </ContextMenuItem>
                    <ContextMenuSeparator />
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
            })}

            <button
              type="button"
              data-slot="desktop-add-workspace"
              onClick={() => navigate("/workspaces/new")}
              className="flex min-h-[82px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[5px] border border-dashed border-border-subtle bg-transparent p-2.5 text-muted-foreground transition-colors outline-none hover:border-border hover:bg-background/45 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <PlusIcon className="size-4" aria-hidden />
              <span className="text-badge">Workspace</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
