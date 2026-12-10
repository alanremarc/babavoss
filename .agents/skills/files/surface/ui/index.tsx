// Files surface UI: read-only project filesystem explorer composed in the kit's 2-layer layout system (Frame.Split,
// Sidebar.Tree / Sidebar.List, Header.Title / Segments / Copy, Content.Empty / Prose / Error) with worktree-shared
// prefs, keyboard shortcuts (Ctrl/Cmd+P find file, Ctrl/Cmd+F find in file, Alt+Z wrap), and Edit Mode inspectors.
import { useCallback, useEffect, useRef, useState } from "react"
import { CheckIcon, Code2Icon, CopyIcon, EyeIcon, FolderOpenIcon, RefreshCwIcon, SearchIcon, WrapTextIcon } from "lucide-react"
import { Button, Content, Frame, Header, usePref } from "babavoss/kit/index.ts"
import { matchRoute, useConventions, useLive, useTab } from "babavoss/shell/ui/index.tsx"
import type { FilesRootView } from "../src/surface.ts"
import { CodeViewer, type ViewMode } from "./code-viewer.tsx"
import { ExplorerSidebar } from "./explorer.tsx"
import { fileIconFor, parentDir } from "./helpers.tsx"
import { FileTabBar } from "./tab-bar.tsx"

const decodeBase64Url = (raw: string): string | null => {
  try {
    const normalized = raw.replace(/-/g, "+").replace(/_/g, "/")
    const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4))
    const bin = atob(normalized + pad)
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))

    return new TextDecoder().decode(bytes)
  } catch {
    return null
  }
}

export default function FilesPage() {
  const { address, route, call } = useTab()
  const { side } = useConventions()
  const { view, error } = useLive<FilesRootView>("/")
  const searchInputRef = useRef<HTMLInputElement>(null)
  const lastDeepLinkRef = useRef<string | null>(null)
  const [wrap, setWrap] = usePref<boolean>("files.wrap", false)
  const [findOpen, setFindOpen] = useState(false)
  const [copiedContent, setCopiedContent] = useState(false)
  const [modeByPath, setModeByPath] = useState<Record<string, ViewMode>>({})

  const openFile = view?.openFile ?? null
  const activeTab = view?.tabs.find((t) => t.path === view.activePath)
  const activeRelPath = activeTab?.relPath ?? openFile?.name ?? ""
  const defaultMode: ViewMode = openFile?.kind === "text" && openFile.previewable === "markdown" ? "preview" : "code"
  const viewMode: ViewMode = openFile ? (modeByPath[openFile.path] ?? defaultMode) : "code"
  const setViewMode = useCallback(
    (next: ViewMode) => {
      if (!openFile) return
      setModeByPath((cur) => ({ ...cur, [openFile.path]: next }))
    },
    [openFile],
  )

  // Deep-link support: if someone navigates directly to /files/open/:file, open that file into the reader.
  useEffect(() => {
    const matched = matchRoute(route, "/open/:file")

    if (!matched?.file) return
    if (lastDeepLinkRef.current === route) return
    lastDeepLinkRef.current = route

    const target = decodeBase64Url(matched.file) ?? matched.file

    if (target && target !== view?.activePath) {
      void call("/", "open", { path: target })
    }
  }, [route, view?.activePath, call])

  // Keyboard shortcuts: Cmd/Ctrl+P focuses filename search, Cmd/Ctrl+F opens inline find, Alt+Z toggles word wrap.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey

      if (mod && event.key.toLowerCase() === "p") {
        event.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()

        return
      }
      if (mod && event.key.toLowerCase() === "f" && openFile?.kind === "text") {
        event.preventDefault()
        if (openFile.previewable && viewMode === "preview") setViewMode("code")
        setFindOpen(true)

        return
      }
      if (event.altKey && event.key.toLowerCase() === "z" && openFile?.kind === "text") {
        event.preventDefault()
        setWrap((was) => !was)
      }
    }

    window.addEventListener("keydown", onKeyDown)

    return () => window.removeEventListener("keydown", onKeyDown)
  }, [openFile, viewMode, setViewMode, setWrap])

  useEffect(() => {
    setCopiedContent(false)
  }, [openFile?.path])

  if (error) return <Content.Error title="Files could not load" message={error} />
  if (!view) return null

  const runOpen = (path: string, pin = false) => void call("/", pin ? "pin" : "open", { path })
  const runPin = (path: string) => void call("/", "pin", { path })
  const runCloseTab = (path: string) => void call("/", "closeTab", { path })
  const runToggleDir = (path: string) => void call("/", "toggleDir", { path })
  const runCollapseAll = () => void call("/", "collapseAll", {})
  const runToggleHidden = () => void call("/", "toggleHidden", {})
  const runRefresh = () => void call("/", "refresh", {})
  const runSearch = (query: string) => void call("/", "search", { query })

  const copyContent = () => {
    if (!openFile || openFile.kind !== "text") return
    void navigator.clipboard
      ?.writeText(openFile.content)
      .then(() => {
        setCopiedContent(true)
        setTimeout(() => setCopiedContent(false), 1500)
      })
      .catch(() => {})
  }

  const uri = view.activeRoute ? `${address}${view.activeRoute}` : address
  const isTextCode = openFile?.kind === "text" && (!openFile.previewable || viewMode === "code")
  const quickFiles = (view.dirs[view.project]?.entries ?? []).filter((e) => e.kind === "file").slice(0, 6)

  return (
    <Frame.Split
      id="files"
      side={side}
      defaultSize="26%"
      minSize="18%"
      maxSize="45%"
      sidebarTitle={view.rootName}
      sidebarLabel="Project files"
      headerLabel="File reader"
      sidebar={
        <ExplorerSidebar
          project={view.project}
          rootName={view.rootName}
          dirs={view.dirs}
          expanded={view.expanded}
          activePath={view.activePath}
          showHidden={view.showHidden}
          searchQuery={view.searchQuery}
          search={view.searchResult}
          searchInputRef={searchInputRef}
          onToggleDir={runToggleDir}
          onOpenFile={runOpen}
          onToggleHidden={runToggleHidden}
          onCollapseAll={runCollapseAll}
          onRefresh={runRefresh}
          onSearch={runSearch}
        />
      }
      headerNav={
        openFile ? (
          <Header.Title meta={parentDir(activeRelPath) || undefined}>{openFile.name}</Header.Title>
        ) : (
          <Header.Title meta="Read-only">{view.rootName}</Header.Title>
        )
      }
      headerTools={
        <>
          {openFile?.kind === "text" && openFile.previewable && (
            <Header.Segments
              label="File lens"
              value={viewMode}
              set={setViewMode}
              options={[
                { id: "preview", label: "Preview", icon: <EyeIcon /> },
                { id: "code", label: "Code", icon: <Code2Icon /> },
              ]}
            />
          )}
          {isTextCode && (
            <>
              <Button variant={findOpen ? "secondary" : "ghost"} size="icon-sm" tip="Find in file (⌘F)" aria-pressed={findOpen} onClick={() => setFindOpen((was) => !was)}>
                <SearchIcon />
              </Button>
              <Button variant={wrap ? "secondary" : "ghost"} size="icon-sm" tip="Toggle word wrap (Alt+Z)" aria-pressed={wrap} onClick={() => setWrap((was) => !was)}>
                <WrapTextIcon />
              </Button>
              <Button variant="ghost" size="icon-sm" tip={copiedContent ? "Copied contents" : "Copy file contents"} onClick={copyContent}>
                {copiedContent ? <CheckIcon /> : <CopyIcon />}
              </Button>
            </>
          )}
          <Header.Copy uri={uri} />
          <Button variant="ghost" size="icon-sm" tip="Refresh" onClick={runRefresh}>
            <RefreshCwIcon />
          </Button>
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <FileTabBar
          tabs={view.tabs}
          activePath={view.activePath}
          onSelect={(path) => runOpen(path, false)}
          onPin={runPin}
          onClose={runCloseTab}
        />

        {openFile ? (
          <CodeViewer
            file={openFile}
            relPath={activeRelPath}
            viewMode={viewMode}
            onViewMode={setViewMode}
            wrap={wrap}
            onToggleWrap={() => setWrap((was) => !was)}
            findOpen={findOpen}
            onFindOpen={setFindOpen}
            onRefresh={runRefresh}
          />
        ) : (
          <Content.Empty>
            <div className="flex flex-col items-center gap-3">
              <FolderOpenIcon aria-hidden className="size-7 text-muted-foreground/50" />
              <div className="flex flex-col gap-1">
                <p className="text-body font-medium text-foreground">Pick a file from {view.rootName}</p>
                <p className="text-meta text-muted-foreground">
                  Single-click previews · double-click pins · <span className="font-mono">⌘P</span> filters files
                </p>
              </div>
              {quickFiles.length > 0 && (
                <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5">
                  {quickFiles.map((entry) => (
                    <button
                      key={entry.path}
                      type="button"
                      onClick={() => runOpen(entry.path, false)}
                      className="inline-flex h-6 items-center gap-1.5 rounded-full bg-foreground/[0.05] px-2.5 text-meta text-foreground/85 transition-colors hover:bg-foreground/[0.1] hover:text-foreground"
                    >
                      {fileIconFor(entry.name)}
                      <span>{entry.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Content.Empty>
        )}
      </div>
    </Frame.Split>
  )
}
