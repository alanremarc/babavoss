// Project filesystem sidebar: recessed filename filter (Ctrl/Cmd+P), compact utility toggles, lazy-loaded
// Sidebar.Tree with double-click-to-pin, and an Edit Mode inspector port exposing live tree state & controls.
import { useEffect, useRef, useState, type RefObject } from "react"
import { ChevronsDownUpIcon, EyeIcon, EyeOffIcon, FolderIcon, RefreshCwIcon, SearchIcon, XIcon } from "lucide-react"
import { Button, Sidebar, useInspector } from "babavoss/kit"
import type { DirEntry, DirListing, SearchResult } from "../src/disk.ts"
import { fileIconFor, parentDir } from "./helpers.tsx"

/** Platform modifier label for keyboard shortcut hints. */
export const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl+"

function TreeBranch({
  dirPath,
  depth,
  dirs,
  expandedSet,
  activePath,
  onToggleDir,
  onOpenFile,
}: {
  dirPath: string
  depth: number
  dirs: Record<string, DirListing>
  expandedSet: Set<string>
  activePath: string | null
  onToggleDir: (path: string) => void
  onOpenFile: (path: string, pin: boolean) => void
}) {
  const listing = dirs[dirPath]

  if (!listing) return null
  if (listing.error) {
    return (
      <div className="px-3 py-1 text-meta text-destructive" style={{ paddingLeft: `${0.5 + depth * 0.75 + 1.125}rem` }}>
        {listing.error}
      </div>
    )
  }
  if (listing.entries.length === 0) {
    return (
      <div className="px-3 py-1 text-meta text-muted-foreground/60 italic" style={{ paddingLeft: `${0.5 + depth * 0.75 + 1.125}rem` }}>
        Empty folder
      </div>
    )
  }

  return (
    <>
      {listing.entries.map((entry: DirEntry) => {
        if (entry.kind === "dir") {
          const isOpen = expandedSet.has(entry.path)
          const childListing = dirs[entry.path]

          return (
            <Sidebar.Group
              key={entry.path}
              label={entry.name}
              depth={depth}
              open={isOpen}
              onToggle={() => onToggleDir(entry.path)}
              count={isOpen && childListing ? childListing.entries.length : undefined}
            >
              {isOpen && (
                <TreeBranch
                  dirPath={entry.path}
                  depth={depth + 1}
                  dirs={dirs}
                  expandedSet={expandedSet}
                  activePath={activePath}
                  onToggleDir={onToggleDir}
                  onOpenFile={onOpenFile}
                />
              )}
            </Sidebar.Group>
          )
        }

        return (
          <Sidebar.Item
            key={entry.path}
            label={entry.name}
            depth={depth}
            icon={fileIconFor(entry.name)}
            active={entry.path === activePath}
            title={entry.isSymlink ? `${entry.name} (symlink)` : entry.name}
            onClick={(event) => onOpenFile(entry.path, event.detail >= 2)}
          />
        )
      })}
    </>
  )
}

export function ExplorerSidebar({
  project,
  rootName,
  dirs,
  expanded,
  activePath,
  showHidden,
  searchQuery,
  search,
  searchInputRef,
  onToggleDir,
  onOpenFile,
  onToggleHidden,
  onCollapseAll,
  onRefresh,
  onSearch,
}: {
  project: string
  rootName: string
  dirs: Record<string, DirListing>
  expanded: string[]
  activePath: string | null
  showHidden: boolean
  searchQuery: string
  search: SearchResult
  searchInputRef: RefObject<HTMLInputElement | null>
  onToggleDir: (path: string) => void
  onOpenFile: (path: string, pin: boolean) => void
  onToggleHidden: () => void
  onCollapseAll: () => void
  onRefresh: () => void
  onSearch: (query: string) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState(searchQuery)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    setDraft(searchQuery)
  }, [searchQuery])

  useEffect(() => () => clearTimeout(timerRef.current), [])

  const scheduleSearch = (next: string) => {
    setDraft(next)
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => onSearch(next), 150)
  }

  const clearSearch = () => {
    clearTimeout(timerRef.current)
    setDraft("")
    onSearch("")
  }

  const expandedSet = new Set(expanded)
  const searching = draft.trim().length > 0

  useInspector(
    {
      id: "files-explorer",
      name: "Explorer Tree",
      slot: "sidebar/tree",
      summary: searching ? `Filtering “${draft.trim()}”` : rootName,
      facts: {
        Folders: expanded.length,
        ...(searching && { Matches: search.hits.length }),
      },
      controls: [
        { id: "hidden", kind: "toggle", label: "Show dotfiles", value: showHidden },
        { id: "collapse", kind: "action", label: "Collapse all", disabled: expanded.length <= 1 },
        { id: "refresh", kind: "action", label: "Refresh" },
      ],
      element: containerRef.current,
    },
    (controlId) => {
      if (controlId === "hidden") onToggleHidden()
      else if (controlId === "collapse") onCollapseAll()
      else if (controlId === "refresh") onRefresh()
    }
  )

  return (
    <div ref={containerRef} className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-border/70 p-2">
        <div className="flex h-6 items-center gap-1.5 rounded-full bg-foreground/[0.04] px-2.5 focus-within:bg-foreground/[0.06]">
          <SearchIcon aria-hidden className="size-glyph shrink-0 text-muted-foreground/70" />
          <input
            ref={searchInputRef}
            type="text"
            value={draft}
            onChange={(e) => scheduleSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                if (draft) {
                  e.stopPropagation()
                  clearSearch()
                } else {
                  e.currentTarget.blur()
                }
              }
            }}
            placeholder={`Find file… (${MOD}P)`}
            aria-label="Find file in project"
            className="w-full min-w-0 bg-transparent text-meta text-foreground outline-none placeholder:text-muted-foreground/70"
          />
          {draft && (
            <button type="button" aria-label="Clear filter" onClick={clearSearch} className="text-muted-foreground hover:text-foreground">
              <XIcon aria-hidden className="size-glyph" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-1 px-0.5">
          <span className="min-w-0 truncate font-mono text-badge tracking-wide text-muted-foreground/80 uppercase">
            {searching ? `${search.hits.length}${search.capped ? "+" : ""} matches` : "Read-only"}
          </span>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              tip={showHidden ? "Hide dotfiles" : "Show dotfiles"}
              aria-pressed={showHidden}
              onClick={onToggleHidden}
            >
              {showHidden ? <EyeIcon /> : <EyeOffIcon />}
            </Button>
            <Button variant="ghost" size="icon-sm" tip="Collapse all folders" onClick={onCollapseAll}>
              <ChevronsDownUpIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" tip="Refresh tree" onClick={onRefresh}>
              <RefreshCwIcon />
            </Button>
          </div>
        </div>
      </div>

      {searching ? (
        <Sidebar.List
          empty={
            <div className="px-3 py-6 text-center text-meta text-muted-foreground">
              No files matching <span className="font-mono text-foreground">{draft.trim()}</span>
            </div>
          }
        >
          {search.hits.length > 0
            ? search.hits.map((hit) => {
                const dir = parentDir(hit.relPath)

                return (
                  <Sidebar.Item
                    key={hit.path}
                    label={hit.name}
                    icon={hit.kind === "dir" ? <FolderIcon aria-hidden className="size-glyph shrink-0 text-muted-foreground/80" /> : fileIconFor(hit.name)}
                    meta={dir || undefined}
                    active={hit.path === activePath}
                    title={hit.relPath}
                    onClick={(event) => {
                      if (hit.kind === "dir") {
                        onToggleDir(hit.path)
                        clearSearch()
                      } else {
                        onOpenFile(hit.path, event.detail >= 2)
                      }
                    }}
                  />
                )
              })
            : null}
        </Sidebar.List>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Sidebar.Tree label={`${rootName} files`}>
            <TreeBranch
              dirPath={project}
              depth={0}
              dirs={dirs}
              expandedSet={expandedSet}
              activePath={activePath}
              onToggleDir={onToggleDir}
              onOpenFile={onOpenFile}
            />
          </Sidebar.Tree>
        </div>
      )}
    </div>
  )
}
