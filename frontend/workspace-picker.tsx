// The page at "/": one panel to open a workspace, add one found on this computer, or browse to a folder

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react"
import {
  ChevronRightIcon,
  CopyIcon,
  CornerLeftUpIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderSearchIcon,
  GitBranchIcon,
  Loader2Icon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react"
import { cn, ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "babavoss/ui"
import {
  type ApiFsBrowseResponse,
  type ApiFsDiscoverResponse,
  type ApiFsPickResponse,
  type ApiHeldCallsResponse,
  type ApiProjectsResponse,
  type ApiProjectSummary,
  DEFAULT_STUDIO_SETTINGS,
  type FsDirectoryEntry,
} from "../sdk/contracts/index.ts"
import { useAppearance } from "./appearance.ts"
import type { StudioBootstrap } from "./context.tsx"
import { type HostApi, useHostConnection } from "./host-connection.ts"
import { BranchName, WorkspaceAvatar } from "./icons.tsx"
import { plural } from "./skills/parts.tsx"
import { folderQuery, isPathQuery, type Place, placeParts, placeRows, workspacePath } from "./workspaces.ts"

/** One line of the panel. Whatever it stands for, a click and Enter do the same thing. */
interface Row {
  readonly key: string
  readonly icon: ReactNode
  readonly label: ReactNode
  readonly note?: ReactNode
  /** Said in the footer while the row is highlighted. */
  readonly detail?: string
  readonly quiet?: boolean
  /** The workspace the row opens, which makes it a real link with a menu. */
  readonly project?: ApiProjectSummary
  readonly run: () => void
  /** Goes inside the folder instead: Tab, or the arrow at the end of the row. */
  readonly enter?: () => void
}

function openWorkspace(project: ApiProjectSummary): void {
  location.assign(workspacePath(project.slug))
}

function PlaceName({ place, nested }: { readonly place: Place; readonly nested: boolean }) {
  const { name, branch } = placeParts(place)

  return (
    <>
      {!nested && <span className="font-medium">{name}</span>}
      {branch && (
        <BranchName branch={branch} icon={false} className={cn("text-body text-foreground/80", !nested && "ml-2")} />
      )}
    </>
  )
}

function placeIcon(place: Place, nested: boolean, listed: boolean): ReactNode {
  return nested ? (
    <GitBranchIcon className="opacity-60" />
  ) : (
    <WorkspaceAvatar
      name={placeParts(place).name}
      className={cn("size-4.5 rounded-[4px] text-[8.5px]", !listed && "bg-transparent text-muted-foreground ring-1 ring-border ring-inset")}
    />
  )
}

function foundDetail(entry: FsDirectoryEntry): string {
  const skills = entry.babaCount || entry.skillCount

  return skills > 0 ? `${entry.displayPath} · ${plural(skills, "skill")}` : entry.displayPath
}

/** Folders on this computer that look like projects, read once. Null until known. */
function useFound(api: HostApi): ApiFsDiscoverResponse | null {
  const [found, setFound] = useState<ApiFsDiscoverResponse | null>(null)

  useEffect(() => {
    let gone = false
    api<ApiFsDiscoverResponse>("/__api/fs/discover").then(
      (res) => !gone && setFound(res),
      () => !gone && setFound({ homeDir: "", nativePickerSupported: false, projects: [] }),
    )

    return () => {
      gone = true
    }
  }, [api])

  return found
}

/** The folder a path in the field leads to. While the next one is read, the last one stays and is `stale`. */
function useFolder(api: HostApi, path: string | null): { readonly folder: ApiFsBrowseResponse | null; readonly stale: boolean } {
  const [read, setRead] = useState<{ readonly path: string; readonly folder: ApiFsBrowseResponse } | null>(null)

  useEffect(() => {
    if (path === null) {
      setRead(null)

      return
    }
    let stale = false
    const timer = setTimeout(() => {
      api<ApiFsBrowseResponse>(`/__api/fs/browse?path=${encodeURIComponent(path)}`).then(
        (folder) => !stale && setRead({ path, folder }),
        () => {},
      )
    }, 60)

    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [api, path])

  return { folder: read?.folder ?? null, stale: path !== null && read?.path !== path }
}

const ROW = "flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[5px] px-2 text-left text-body outline-none"

function PanelRow({
  row,
  index,
  highlighted,
  busy,
  onHighlight,
  onRemove,
}: {
  readonly row: Row
  readonly index: number
  readonly highlighted: boolean
  readonly busy: boolean
  readonly onHighlight: () => void
  readonly onRemove: (project: ApiProjectSummary) => void
}) {
  const { project } = row
  const className = cn(ROW, row.quiet ? "text-muted-foreground" : "text-foreground")
  const content = (
    <>
      <span aria-hidden className="grid size-4.5 shrink-0 place-items-center text-muted-foreground [&_svg]:size-3.5">
        {busy ? <Loader2Icon className="animate-spin" /> : row.icon}
      </span>
      <span className={cn("min-w-0 flex-1 truncate", project && !project.exists && "line-through opacity-60")}>{row.label}</span>
      {row.note && <span className="shrink-0 text-meta text-muted-foreground tabular-nums">{row.note}</span>}
    </>
  )
  const body = (
    <div
      id={`workspace-row-${index}`}
      role="option"
      aria-selected={highlighted}
      data-slot="workspace-row"
      data-row={row.key}
      onPointerMove={onHighlight}
      className={cn("flex items-center rounded-[5px]", highlighted && "bg-foreground/[0.07]")}
    >
      {project ? (
        <a href={workspacePath(project.slug)} tabIndex={-1} className={className}>
          {content}
        </a>
      ) : (
        <button type="button" tabIndex={-1} onClick={row.run} className={className}>
          {content}
        </button>
      )}
      {row.enter && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Look inside"
          title="Look inside (Tab)"
          onClick={row.enter}
          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-[5px] text-muted-foreground hover:text-foreground"
        >
          <ChevronRightIcon className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  )

  return project ? (
    <ContextMenu>
      <ContextMenuTrigger asChild>{body}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-44">
        <ContextMenuItem onSelect={() => void navigator.clipboard?.writeText(project.path)}>
          <CopyIcon aria-hidden />
          Copy path
        </ContextMenuItem>
        <ContextMenuItem variant="destructive" onSelect={() => onRemove(project)}>
          <Trash2Icon aria-hidden />
          Remove from list
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  ) : (
    body
  )
}

export function WorkspacePicker({ bootstrap }: { readonly bootstrap: StudioBootstrap }) {
  const [projects, setProjects] = useState<readonly ApiProjectSummary[]>(() => bootstrap.initial?.projects ?? [])
  const [calls, setCalls] = useState(() => bootstrap.initial?.heldCalls ?? [])
  const [query, setQuery] = useState("")
  const [addingAsked, setAddingAsked] = useState(false)
  /** Null until the person moves, so the panel can propose a row of its own. */
  const [highlight, setHighlight] = useState<number | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const waitingKey = useRef<"run" | "enter" | null>(null)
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

  const browsing = isPathQuery(query)
  const adding = addingAsked || projects.length === 0
  const found = useFound(api)
  const { folder, stale } = useFolder(api, browsing ? query.trim() : null)
  const listed = new Map(projects.map((p) => [p.path, p]))

  const type = (text: string) => {
    setQuery(text)
    setHighlight(null)
    setError(null)
    waitingKey.current = null
    inputRef.current?.focus()
  }

  const add = async (key: string, path: string, name?: string) => {
    const known = listed.get(path)
    if (known) {
      openWorkspace(known)

      return
    }
    setBusyKey(key)
    setError(null)
    try {
      openWorkspace(
        await api<ApiProjectSummary>("/__api/projects", {
          method: "POST",
          body: JSON.stringify({ path, ...(name ? { name } : {}) }),
        }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusyKey(null)
    }
  }

  const askSystem = async () => {
    setBusyKey("system")
    setError(null)
    try {
      const picked = await api<ApiFsPickResponse>("/__api/fs/pick", {
        method: "POST",
        headers: { "x-baba-consent": "user-confirmed" },
        body: "{}",
      })
      if (picked.path) {
        await add("system", picked.path)
      } else if (!picked.supported) {
        setError(picked.message ?? "This computer has no folder dialog to open")
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyKey(null)
    }
  }

  // A call's own folder can be a resolved symlink, so its link names the workspace instead.
  const waitingIn = (project: ApiProjectSummary): number =>
    calls.filter((call) => new URL(call.studioUrl).pathname.startsWith(`${workspacePath(project.slug)}/`)).length

  const workspaceNote = (project: ApiProjectSummary): ReactNode => {
    const waiting = waitingIn(project)
    if (waiting > 0) {
      return (
        <span data-slot="workspace-waiting" className="flex items-center gap-1.5 text-foreground">
          <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-destructive" />
          {waiting} waiting for you
        </span>
      )
    }

    return project.openTasks > 0 ? plural(project.openTasks, "task") : undefined
  }

  const workspaceRows = (): readonly Row[] =>
    placeRows(projects, query).map(({ place, nested }) => ({
      key: place.path,
      icon: placeIcon(place, nested, true),
      label: <PlaceName place={place} nested={nested} />,
      note: workspaceNote(place),
      detail: place.exists ? place.displayPath ?? place.path : "This folder is missing",
      project: place,
      run: () => openWorkspace(place),
    }))

  const missing = (found?.projects ?? []).filter((entry) => !listed.has(entry.path))
  const foundRows = (): readonly Row[] =>
    placeRows(missing, query).map(({ place, nested }) => ({
      key: place.path,
      icon: placeIcon(place, nested, false),
      label: <PlaceName place={place} nested={nested} />,
      note: adding ? undefined : "add",
      detail: foundDetail(place),
      run: () => void add(place.path, place.path, place.name),
      enter: () => type(folderQuery(place.path, found?.homeDir ?? "")),
    }))

  const folderRows = (): readonly Row[] => {
    if (!folder) {
      return []
    }
    const { current, entries, homeDir, parentDir, prefix } = folder

    return [
      ...(current && !prefix
        ? [
            {
              key: "here",
              icon: listed.has(current.path) ? <FolderOpenIcon /> : <PlusIcon />,
              label: `${listed.has(current.path) ? "Open" : "Add"} ${placeParts(current).name}`,
              detail: foundDetail(current),
              run: () => void add("here", current.path, current.name),
            },
          ]
        : []),
      ...(parentDir && !prefix
        ? [
            {
              key: "up",
              icon: <CornerLeftUpIcon />,
              label: "Up",
              detail: folderQuery(parentDir, homeDir),
              quiet: true,
              run: () => type(folderQuery(parentDir, homeDir)),
            },
          ]
        : []),
      ...entries.map((entry): Row => {
        const enter = () => type(folderQuery(entry.path, homeDir))
        const isProject = entry.isGit || entry.babaCount > 0 || entry.skillCount > 0
        const known = listed.has(entry.path)

        return {
          key: entry.path,
          icon: isProject ? placeIcon(entry, false, known) : <FolderIcon />,
          label: isProject ? <PlaceName place={entry} nested={false} /> : entry.name,
          note: isProject ? (known ? "open" : "add") : undefined,
          detail: foundDetail(entry),
          run: isProject ? () => void add(entry.path, entry.path, entry.name) : enter,
          enter,
        }
      }),
    ]
  }

  const browseRow: Row = {
    key: "browse",
    icon: <FolderSearchIcon />,
    label: "Browse folders",
    detail: "Or type a path, like ~/Work",
    quiet: true,
    run: () => type("~/"),
  }
  const systemRow: Row = {
    key: "system",
    icon: <FolderOpenIcon />,
    label: "Choose in the system dialog",
    detail: "Opens this computer's own folder dialog",
    quiet: true,
    run: () => void askSystem(),
  }
  const addRow: Row = {
    key: "add",
    icon: <PlusIcon />,
    label: "Add workspace",
    note: missing.length > 0 ? `${missing.length} found` : undefined,
    detail: "Projects on this computer that are not in the list yet",
    quiet: true,
    run: () => {
      setAddingAsked(true)
      type("")
    },
  }
  const byHand = [browseRow, ...(found?.nativePickerSupported ? [systemRow] : [])]
  const rows: readonly Row[] = browsing
    ? folderRows()
    : adding
      ? [...foundRows(), ...byHand]
      : query.trim()
        ? [...workspaceRows(), ...foundRows(), browseRow]
        : [...workspaceRows(), addRow]

  // An untouched list proposes the workspace used last. Anything typed proposes its first match.
  const lastUsed = projects.reduce<ApiProjectSummary | undefined>(
    (last, p) => (!last || p.lastSeenAt > last.lastSeenAt ? p : last),
    undefined,
  )
  const proposed = adding || query.trim() ? 0 : Math.max(0, rows.findIndex((row) => row.key === lastUsed?.path))
  const highlighted = Math.min(highlight ?? proposed, Math.max(0, rows.length - 1))
  const current = rows[highlighted]

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [current?.key])

  // While a folder is read, the rows still belong to the one before, so the key waits for its own rows.
  const act = (kind: "run" | "enter") => {
    if (stale) {
      waitingKey.current = kind
    } else {
      current?.[kind]?.()
    }
  }
  useEffect(() => {
    const kind = waitingKey.current
    if (!stale && kind) {
      waitingKey.current = null
      act(kind)
    }
  }, [stale])

  const move = (step: number) => {
    if (rows.length > 0) {
      setHighlight((highlighted + step + rows.length) % rows.length)
    }
  }
  const back = () => {
    if (!query) {
      setAddingAsked(false)
    }
    type("")
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || busyKey) {
      return
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      move(e.key === "ArrowDown" ? 1 : -1)
    } else if (e.key === "Enter") {
      e.preventDefault()
      act("run")
    } else if (e.key === "Tab" && !e.shiftKey && (stale || current?.enter)) {
      e.preventDefault()
      act("enter")
    } else if (e.key === "Escape") {
      e.preventDefault()
      back()
    }
  }

  const unknown = bootstrap.initial?.unknownWorkspace
  const title = adding ? "Add a workspace" : "Open a workspace"
  const status = lostConnection
    ? "Reconnecting"
    : browsing
      ? !folder
        ? ""
        : folder.exists
          ? rows.length === 0 && "No folder starts with that"
          : "There is no such folder"
      : adding && !found
        ? "Looking for projects"
        : query.trim() && rows.length === (adding ? byHand.length : 1) && "Nothing matches"

  return (
    <main
      data-slot="workspace-picker"
      className="flex h-dvh min-h-64 justify-center bg-well px-6 pt-[12vh] pb-12 text-body text-foreground"
    >
      <div className="flex max-h-full w-full max-w-lg flex-col self-start overflow-hidden rounded-lg border border-border bg-background">
        <div className="flex h-10 shrink-0 items-center gap-2.5 border-b border-border-subtle px-3">
          <span aria-hidden className="grid size-4.5 shrink-0 place-items-center text-muted-foreground">
            {adding ? <PlusIcon className="size-3.5" /> : <SearchIcon className="size-3.5" />}
          </span>
          <input
            ref={inputRef}
            autoFocus
            type="text"
            role="combobox"
            aria-label={title}
            aria-expanded
            aria-controls="workspace-rows"
            aria-activedescendant={current ? `workspace-row-${highlighted}` : undefined}
            data-slot="workspace-search"
            placeholder={title}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => type(e.target.value)}
            onKeyDown={onKeyDown}
            className="h-full min-w-0 flex-1 bg-transparent text-body text-foreground outline-none placeholder:text-subtle-foreground"
          />
          {(query || (addingAsked && projects.length > 0)) && (
            <button
              type="button"
              onClick={back}
              className="cursor-pointer rounded-[4px] px-1 text-meta text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {query ? "Clear" : "Back"}
            </button>
          )}
        </div>

        <div ref={listRef} id="workspace-rows" role="listbox" aria-label={title} className="min-h-0 overflow-y-auto p-1">
          {status && (
            <p role="status" className="flex h-7 items-center px-2 text-muted-foreground">
              {status}
            </p>
          )}
          {rows.map((row, i) => (
            <PanelRow
              key={row.key}
              row={row}
              index={i}
              highlighted={i === highlighted}
              busy={busyKey === row.key}
              onHighlight={() => setHighlight(i)}
              onRemove={(project) =>
                void api(`/__api/projects/${encodeURIComponent(project.slug)}`, { method: "DELETE" }).then(refresh, (err: unknown) =>
                  setError(err instanceof Error ? err.message : String(err)),
                )
              }
            />
          ))}
        </div>

        <p
          data-slot="workspace-detail"
          className={cn(
            "flex h-7 shrink-0 items-center border-t border-border-subtle px-3 text-meta",
            error ? "text-destructive" : "text-muted-foreground",
          )}
        >
          <span className="truncate">
            {error ?? (unknown && highlight === null && !query ? `No workspace named ${unknown}` : current?.detail ?? "Type a path, like ~/Work")}
          </span>
        </p>
      </div>
    </main>
  )
}
