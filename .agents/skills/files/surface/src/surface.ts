// Files surface: strictly read-only project filesystem explorer with lazy directory loading, preview & pinned file
// tabs, bounded text/image/binary inspection, fast BFS filename search, and addressable `/open/:file` routes.
import { basename, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { action, detail, surface, view, type Update, type View } from "babavoss/core/index.ts"
import {
  ancestorsBetween,
  decodeRoutePath,
  displayRelative,
  encodeRoutePath,
  nodeDiskIO,
  normalizePath,
  type DirListing,
  type DiskIO,
  type FileView,
  type SearchResult,
} from "./disk.ts"

export type FileTab = {
  path: string
  pinned: boolean
}

export type FilesState = {
  project: string
  expanded: string[]
  tabs: FileTab[]
  activePath: string | null
  showHidden: boolean
  searchQuery: string
  recent: string[]
  revision: number
}

export type FilesTabView = {
  path: string
  name: string
  relPath: string
  pinned: boolean
  active: boolean
  route: string
}

export type FilesRootView = {
  readOnly: true
  project: string
  rootName: string
  showHidden: boolean
  searchQuery: string
  expanded: string[]
  activePath: string | null
  activeRoute: string | null
  tabs: FilesTabView[]
  openFile: FileView | null
  dirs: Record<string, DirListing>
  searchResult: SearchResult
  recent: string[]
  revision: number
}

export type FilesFileRouteView = {
  readOnly: true
  project: string
  path: string
  relPath: string
  file: FileView
}

const MAX_RECENT = 15

const defaultProject = (): string => {
  const fromEnv = process.env.BABAVOSS_PROJECT_DIR?.trim()

  if (fromEnv) return resolve(fromEnv)

  return resolve(fileURLToPath(new URL("../../../../../", import.meta.url)))
}

const dedupe = (items: string[]): string[] => [...new Set(items)]

const initialState = (project: string): FilesState => ({
  project,
  expanded: [project],
  tabs: [],
  activePath: null,
  showHidden: false,
  searchQuery: "",
  recent: [],
  revision: 0,
})

const restoreState = (raw: unknown, project: string): FilesState => {
  const base = initialState(project)

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base

  const obj = raw as Record<string, unknown>
  const expanded = Array.isArray(obj.expanded)
    ? dedupe([project, ...obj.expanded.filter((v): v is string => typeof v === "string" && v.length > 0)])
    : base.expanded
  const tabs: FileTab[] = Array.isArray(obj.tabs)
    ? obj.tabs
        .filter((t): t is Record<string, unknown> => !!t && typeof t === "object" && typeof (t as { path?: unknown }).path === "string")
        .map((t) => ({ path: String(t.path), pinned: Boolean(t.pinned) }))
    : []
  const activePath =
    typeof obj.activePath === "string" && tabs.some((t) => t.path === obj.activePath)
      ? obj.activePath
      : (tabs[0]?.path ?? null)
  const showHidden = typeof obj.showHidden === "boolean" ? obj.showHidden : false
  const searchQuery = typeof obj.searchQuery === "string" ? obj.searchQuery : ""
  const recent = Array.isArray(obj.recent)
    ? obj.recent.filter((v): v is string => typeof v === "string" && v.length > 0).slice(0, MAX_RECENT)
    : []

  return { project, expanded, tabs, activePath, showHidden, searchQuery, recent, revision: 0 }
}

const toDetailFileView = (file: FileView | null): View | null => {
  if (!file) return null
  if (file.kind === "text") {
    return {
      ...file,
      content: detail(file.content),
    }
  }
  if (file.kind === "image") {
    return {
      ...file,
      dataUrl: detail(file.dataUrl),
    }
  }
  if (file.kind === "binary") {
    return {
      ...file,
      hexPreview: detail(file.hexPreview),
    }
  }

  return file
}

export function createFilesSurface(options?: { project?: string; io?: DiskIO }) {
  const project = resolve(options?.project ?? defaultProject())
  const io = options?.io ?? nodeDiskIO

  const openTarget = (model: FilesState, rawPath: string, wantPin: boolean): Update<FilesState, never> => {
    const trimmed = rawPath.trim()

    if (!trimmed) return { refused: "path is required" }

    const target = normalizePath(trimmed, model.project)
    const kind = io.statKind(target)

    if (!kind) return { refused: `path not found: ${displayRelative(target, model.project)}` }

    if (kind === "dir") {
      const expanded = dedupe([...model.expanded, ...ancestorsBetween(model.project, target), target])

      return { model: { ...model, expanded } }
    }

    const existingIndex = model.tabs.findIndex((t) => t.path === target)
    let nextTabs: FileTab[]

    if (existingIndex >= 0) {
      nextTabs = model.tabs.map((t, i) => (i === existingIndex ? { ...t, pinned: t.pinned || wantPin } : t))
    } else if (wantPin) {
      nextTabs = [...model.tabs, { path: target, pinned: true }]
    } else {
      const previewIndex = model.tabs.findIndex((t) => !t.pinned)

      if (previewIndex >= 0) {
        nextTabs = model.tabs.map((t, i) => (i === previewIndex ? { path: target, pinned: false } : t))
      } else {
        nextTabs = [...model.tabs, { path: target, pinned: false }]
      }
    }

    const expanded = dedupe([...model.expanded, ...ancestorsBetween(model.project, target)])
    const recent = [target, ...model.recent.filter((p) => p !== target)].slice(0, MAX_RECENT)

    return {
      model: {
        ...model,
        expanded,
        tabs: nextTabs,
        activePath: target,
        recent,
      },
    }
  }

  const open = action({
    name: "open",
    description: "opens a file in preview mode (or expands a directory) in read-only mode",
    subject: {},
    inputs: { path: "string" },
    update: (model: FilesState, { path }) => openTarget(model, path, false),
  })

  const pin = action({
    name: "pin",
    description: "opens a file as a pinned tab, or pins an already open preview tab",
    subject: {},
    inputs: { path: "string" },
    update: (model: FilesState, { path }) => openTarget(model, path, true),
  })

  const closeTab = action({
    name: "closeTab",
    description: "closes an open file tab and focuses its neighbor",
    subject: {},
    inputs: { path: "string" },
    update(model: FilesState, { path }): Update<FilesState, never> {
      const target = normalizePath(path, model.project)
      const idx = model.tabs.findIndex((t) => t.path === target)

      if (idx < 0) return { refused: "tab is not open" }

      const nextTabs = model.tabs.filter((_, i) => i !== idx)
      let nextActive = model.activePath

      if (model.activePath === target) {
        nextActive = nextTabs[idx]?.path ?? nextTabs[idx - 1]?.path ?? null
      }

      return {
        model: {
          ...model,
          tabs: nextTabs,
          activePath: nextActive,
        },
      }
    },
  })

  const toggleDir = action({
    name: "toggleDir",
    description: "expands or collapses a directory in the lazy project tree",
    subject: {},
    inputs: { path: "string" },
    update(model: FilesState, { path }): Update<FilesState, never> {
      const target = normalizePath(path, model.project)

      if (target === model.project) {
        return { model: { ...model, expanded: dedupe([model.project, ...model.expanded]) } }
      }
      if (model.expanded.includes(target)) {
        return { model: { ...model, expanded: model.expanded.filter((p) => p !== target) } }
      }
      if (io.statKind(target) !== "dir") {
        return { refused: `not a directory: ${displayRelative(target, model.project)}` }
      }

      return { model: { ...model, expanded: dedupe([...model.expanded, ...ancestorsBetween(model.project, target), target]) } }
    },
  })

  const expandDir = action({
    name: "expandDir",
    description: "ensures a directory and its ancestors inside the project root are expanded",
    subject: {},
    inputs: { path: "string" },
    update(model: FilesState, { path }): Update<FilesState, never> {
      const target = normalizePath(path, model.project)

      if (io.statKind(target) !== "dir") {
        return { refused: `not a directory: ${displayRelative(target, model.project)}` }
      }

      return { model: { ...model, expanded: dedupe([...model.expanded, ...ancestorsBetween(model.project, target), target]) } }
    },
  })

  const collapseAll = action({
    name: "collapseAll",
    description: "collapses every expanded folder back to the project root",
    subject: {},
    inputs: {},
    update: (model: FilesState): Update<FilesState, never> => ({
      model: { ...model, expanded: [model.project] },
    }),
  })

  const toggleHidden = action({
    name: "toggleHidden",
    description: "toggles visibility of dotfiles and dotfolders in the explorer",
    subject: {},
    inputs: {},
    update: (model: FilesState): Update<FilesState, never> => ({
      model: { ...model, showHidden: !model.showHidden },
    }),
  })

  const search = action({
    name: "search",
    description: "filters project files by name or path fragment (empty string clears search)",
    subject: {},
    inputs: { query: "string" },
    update: (model: FilesState, { query }): Update<FilesState, never> => ({
      model: { ...model, searchQuery: query },
    }),
  })

  const refresh = action({
    name: "refresh",
    description: "re-reads expanded directories and the active file from disk",
    subject: {},
    inputs: {},
    update: (model: FilesState): Update<FilesState, never> => ({
      model: { ...model, revision: model.revision + 1 },
    }),
  })

  const pages = view([open, pin, closeTab, toggleDir, expandDir, collapseAll, toggleHidden, search, refresh], {
    "/": (model: FilesState) => {
      const dirs: Record<string, DirListing> = {}

      for (const dir of model.expanded) {
        dirs[dir] = io.listDir(dir, model.showHidden)
      }

      const openFile = model.activePath ? io.readFile(model.activePath) : null
      const searchResult = io.searchFiles(model.project, model.searchQuery, model.showHidden)
      const tabs: FilesTabView[] = model.tabs.map((tab) => ({
        path: tab.path,
        name: basename(tab.path) || tab.path,
        relPath: displayRelative(tab.path, model.project),
        pinned: tab.pinned,
        active: tab.path === model.activePath,
        route: `/open/${encodeRoutePath(tab.path)}`,
      }))

      return {
        title: "Files",
        readOnly: true,
        project: model.project,
        rootName: basename(model.project) || model.project,
        showHidden: model.showHidden,
        searchQuery: model.searchQuery,
        expanded: model.expanded,
        activePath: model.activePath,
        activeRoute: model.activePath ? `/open/${encodeRoutePath(model.activePath)}` : null,
        tabs,
        openFile: toDetailFileView(openFile),
        dirs: detail(dirs),
        searchResult: detail(searchResult),
        recent: detail(model.recent),
        revision: model.revision,
        open: open.bind({}),
        pin: pin.bind({}),
        closeTab: closeTab.bind({}),
        toggleDir: toggleDir.bind({}),
        expandDir: expandDir.bind({}),
        collapseAll: collapseAll.bind({}),
        toggleHidden: toggleHidden.bind({}),
        search: search.bind({}),
        refresh: refresh.bind({}),
      }
    },
    "/open/:file": (model: FilesState, { file: rawParam }) => {
      const target = decodeRoutePath(rawParam ?? "", model.project)
      const file = io.readFile(target)

      return {
        readOnly: true,
        project: model.project,
        path: target,
        relPath: displayRelative(target, model.project),
        file: toDetailFileView(file) as View,
        open: open.bind({}),
        pin: pin.bind({}),
        closeTab: closeTab.bind({}),
        refresh: refresh.bind({}),
      }
    },
  })

  return surface<FilesState, { kind: "none" }, never>({
    description:
      "Read-only filesystem explorer for showing code, Markdown, SVG, images, or binary files on a shared surface. Use when presenting files to the person, not to replace the agent's own fs tools.",
    init: () => initialState(project),
    restore: (saved) => restoreState(saved, project),
    view: pages.view,
    update(model, message) {
      if (message.kind === "call") return pages.update(model, message)

      return { model }
    },
    run: async () => {},
    failed: () => ({ kind: "none" }),
  })
}

export default createFilesSurface()
