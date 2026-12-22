// The page at "/": pick the workspace this browser tab will host, or add one

import { useState } from "react"
import { CopyIcon, CornerDownRightIcon, PlusIcon, Trash2Icon } from "lucide-react"
import {
  Alert,
  AlertTitle,
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "babavoss/ui"
import {
  type ApiHeldCallsResponse,
  type ApiProjectsResponse,
  type ApiProjectSummary,
  DEFAULT_STUDIO_SETTINGS,
} from "../sdk/contracts/index.ts"
import { useAppearance } from "./appearance.ts"
import type { StudioBootstrap } from "./context.tsx"
import { useHostConnection } from "./host-connection.ts"
import { WorkspaceAvatar } from "./icons.tsx"
import { ProjectPicker } from "./project-picker.tsx"
import { plural, RING } from "./skills/parts.tsx"
import { workspacePath, type WorkspaceRow, workspaceRows } from "./workspaces.ts"

function openWorkspace(project: ApiProjectSummary): void {
  location.assign(workspacePath(project.slug))
}

function Row({
  row,
  highlighted,
  waiting,
  onHighlight,
  onRemove,
}: {
  readonly row: WorkspaceRow
  readonly highlighted: boolean
  /** Host calls waiting for the person in this workspace. */
  readonly waiting: number
  readonly onHighlight: () => void
  readonly onRemove: () => void
}) {
  const { project, label, nested } = row

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <a
          href={workspacePath(project.slug)}
          role="option"
          aria-selected={highlighted}
          data-slot="workspace-row"
          data-workspace={project.slug}
          onPointerMove={onHighlight}
          className={cn(
            "flex h-11 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-body text-foreground",
            nested && "h-9 pl-5",
            highlighted && "bg-foreground/[0.07]",
            RING,
          )}
        >
          {nested ? (
            <CornerDownRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          ) : (
            <WorkspaceAvatar name={label} className="size-6 rounded-[5px] text-[10px]" />
          )}
          <span className={cn("shrink-0 truncate max-sm:max-w-40", nested ? "max-w-72" : "max-w-56 font-medium", !project.exists && "line-through")}>
            {label}
          </span>
          <span className="min-w-0 flex-1 truncate text-meta text-muted-foreground">
            {project.exists ? project.displayPath ?? project.path : "folder is missing"}
          </span>
          {waiting > 0 && (
            <span data-slot="workspace-waiting" className="flex shrink-0 items-center gap-1.5 text-meta text-foreground">
              <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-destructive" />
              {waiting} waiting for you
            </span>
          )}
          {project.openTasks > 0 && (
            <span className="shrink-0 text-meta text-muted-foreground tabular-nums">{plural(project.openTasks, "task")}</span>
          )}
        </a>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-44">
        <ContextMenuItem onSelect={() => void navigator.clipboard?.writeText(project.path)}>
          <CopyIcon aria-hidden />
          Copy path
        </ContextMenuItem>
        <ContextMenuItem variant="destructive" onSelect={onRemove}>
          <Trash2Icon aria-hidden />
          Remove from list
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function WorkspacePicker({ bootstrap }: { readonly bootstrap: StudioBootstrap }) {
  const [projects, setProjects] = useState<readonly ApiProjectSummary[]>(() => bootstrap.initial?.projects ?? [])
  const [calls, setCalls] = useState(() => bootstrap.initial?.heldCalls ?? [])
  const [query, setQuery] = useState("")
  const [highlight, setHighlight] = useState(0)
  /** The text to start adding from, or null while picking. */
  const [adding, setAdding] = useState<string | null>(null)
  useAppearance(bootstrap.settings ?? DEFAULT_STUDIO_SETTINGS)

  const refresh = async () => {
    try {
      const [listed, held] = await Promise.all([
        api<ApiProjectsResponse>("/__api/projects"),
        api<ApiHeldCallsResponse>("/__api/calls"),
      ])
      setProjects(listed.projects ?? [])
      setCalls(held.calls ?? [])
    } catch {
      // The stream reports a lost host, and its return refreshes the list.
    }
  }
  const { api, lostConnection } = useHostConnection(bootstrap, {
    onOpen: () => void refresh(),
    onEvent: ({ type }) => {
      if (type === "projects_changed" || type === "calls_changed") {
        void refresh()
      }
    },
  })

  const rows = workspaceRows(projects, query)
  const highlighted = Math.min(highlight, Math.max(0, rows.length - 1))
  const unknown = bootstrap.initial?.unknownWorkspace
  // A call's own folder can be a resolved symlink, so its link names the workspace instead.
  const waitingIn = (project: ApiProjectSummary): number =>
    calls.filter((call) => new URL(call.studioUrl).pathname.startsWith(`${workspacePath(project.slug)}/`)).length

  return (
    <main
      data-slot="workspace-picker"
      className="stable-gutter flex h-dvh min-h-64 justify-center overflow-y-auto bg-well px-6 pt-[12vh] pb-12 text-body text-foreground"
    >
      <div className="flex w-full max-w-2xl flex-col gap-4 self-start">
        {lostConnection && (
          <Alert>
            <AlertTitle>Reconnecting</AlertTitle>
          </Alert>
        )}
        {unknown && (
          <p role="status" className="px-1 text-muted-foreground">
            No workspace named <span className="font-medium text-foreground">{unknown}</span>. Pick one below.
          </p>
        )}

        {adding !== null || projects.length === 0 ? (
          <ProjectPicker
            api={api}
            existingProjects={projects}
            initialQuery={adding ?? ""}
            canClose={projects.length > 0}
            onSelectExisting={openWorkspace}
            onAdded={openWorkspace}
            onClose={() => setAdding(null)}
            className="bg-background"
          />
        ) : (
          <>
            <input
              autoFocus
              type="text"
              role="combobox"
              aria-label="Open a workspace"
              aria-expanded
              aria-controls="workspace-rows"
              data-slot="workspace-search"
              placeholder="Open a workspace"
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
                  setHighlight(Math.max(0, Math.min(rows.length - 1, highlighted + (e.key === "ArrowDown" ? 1 : -1))))
                } else if (e.key === "Enter") {
                  const row = rows[highlighted]
                  if (row) {
                    openWorkspace(row.project)
                  } else {
                    setAdding(query.trim())
                  }
                } else if (e.key === "Escape") {
                  setQuery("")
                }
              }}
              className="h-11 w-full rounded-lg border border-border bg-background px-3.5 text-title text-foreground outline-none placeholder:text-subtle-foreground focus-visible:border-ring"
            />

            <div className="flex flex-col">
              <div id="workspace-rows" role="listbox" aria-label="Workspaces" className="flex flex-col">
                {rows.map((row, i) => (
                  <Row
                    key={row.project.slug}
                    row={row}
                    highlighted={i === highlighted}
                    waiting={waitingIn(row.project)}
                    onHighlight={() => setHighlight(i)}
                    onRemove={() =>
                      void api(`/__api/projects/${encodeURIComponent(row.project.slug)}`, { method: "DELETE" }).then(
                        refresh,
                        () => {},
                      )
                    }
                  />
                ))}
              </div>
              <button
                type="button"
                data-slot="add-workspace"
                onClick={() => setAdding(query.trim())}
                className={cn(
                  "flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-muted-foreground transition-colors hover:text-foreground",
                  RING,
                )}
              >
                <span className="grid size-6 shrink-0 place-items-center">
                  <PlusIcon className="size-3.5" aria-hidden />
                </span>
                {rows.length === 0 ? `No match. Add “${query.trim()}”` : "Add workspace"}
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
