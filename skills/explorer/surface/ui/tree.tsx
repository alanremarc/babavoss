// The project's tree in the sidebar: a file-name filter (Ctrl/Cmd+P), a few utility toggles, and the lazy tree whose
// rows carry the three quiet marks (changed, kept, planned). A click opens a file, a double-click pins it; a directory
// unfolds. An Edit Mode port tells how many folders are open and how many rows carry a mark.
import { useEffect, useRef, useState, type RefObject } from "react"
import { ChevronsDownUpIcon, EyeIcon, EyeOffIcon, FolderIcon, RefreshCwIcon, SearchIcon, XIcon } from "lucide-react"
import { Button, Sidebar, useInspector } from "babavoss/kit"
import { modKey } from "babavoss/ui"
import { fileIconFor, parentDir } from "./helpers.tsx"
import { Marks } from "./marks.tsx"
import type { Entry, Overview, Tree } from "./types.ts"

type Acts = { onFold: (path: string) => void; onOpen: (path: string, pin: boolean) => void }

function Branch({ dir, depth, tree, active, acts }: { dir: string; depth: number; tree: Tree; active: string | null; acts: Acts }) {
  const listing = tree.dirs[dir]
  const pad = { paddingLeft: `${0.5 + depth * 0.75 + 1.125}rem` }

  if (!listing) return null
  if (listing.error) return <div className="px-3 py-1 text-meta text-destructive" style={pad}>{listing.error}</div>
  if (listing.entries.length === 0) return <div className="px-3 py-1 text-meta text-muted-foreground/60 italic" style={pad}>Empty folder</div>

  return (
    <>
      {listing.entries.map((entry: Entry) =>
        entry.kind === "dir" ? (
          <Sidebar.Group
            key={entry.path}
            label={
              <span className="flex w-full min-w-0 items-center">
                <span className="truncate">{entry.name}</span>
                <Marks changed={entry.changed} kept={entry.kept} planned={entry.planned} />
              </span>
            }
            depth={depth}
            open={tree.expanded.includes(entry.path)}
            onToggle={() => acts.onFold(entry.path)}
          >
            {tree.expanded.includes(entry.path) && <Branch dir={entry.path} depth={depth + 1} tree={tree} active={active} acts={acts} />}
          </Sidebar.Group>
        ) : (
          <Sidebar.Item
            key={entry.path}
            label={entry.name}
            depth={depth}
            icon={fileIconFor(entry.name)}
            active={entry.path === active}
            title={entry.symlink ? `${entry.path} (symlink)` : entry.path}
            meta={<Marks changed={entry.changed} kept={entry.kept} planned={entry.planned} />}
            onClick={(event) => acts.onOpen(entry.path, event.detail >= 2)}
          />
        )
      )}
    </>
  )
}

export function TreeSidebar({
  tree,
  search,
  active,
  inputRef,
  onFold,
  onOpen,
  onReveal,
  onHidden,
  onRefresh,
  onSearch,
}: {
  tree: Tree
  search: Overview["found"]
  active: string | null
  inputRef: RefObject<HTMLInputElement | null>
  onFold: (path: string) => void
  onOpen: (path: string, pin: boolean) => void
  onReveal: (path: string) => void
  onHidden: () => void
  onRefresh: () => void
  onSearch: (query: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState(search?.query ?? "")
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const searching = draft.trim().length > 0
  const marked = Object.values(tree.dirs).reduce((sum, dir) => sum + dir.entries.filter((e) => e.changed || e.kept || e.planned).length, 0)

  useEffect(() => setDraft(search?.query ?? ""), [search?.query])
  useEffect(() => () => clearTimeout(timer.current), [])

  const schedule = (next: string) => {
    setDraft(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => onSearch(next), 200)
  }
  const clear = () => {
    clearTimeout(timer.current)
    setDraft("")
    onSearch("")
  }

  useInspector(
    {
      id: "explorer-tree",
      name: "Tree",
      slot: "sidebar/tree",
      summary: searching ? `Filtering “${draft.trim()}”` : tree.project,
      facts: { Folders: tree.expanded.length, Marked: marked, ...(searching && { Matches: search?.hits.length ?? 0 }) },
      controls: [
        { id: "hidden", kind: "toggle", label: "Show dotfiles", value: tree.hidden },
        { id: "fold", kind: "action", label: "Fold all", disabled: tree.expanded.length <= 1 },
        { id: "refresh", kind: "action", label: "Read again" },
      ],
      element: box.current,
    },
    (control) => {
      if (control === "hidden") onHidden()
      else if (control === "fold") onFold("")
      else if (control === "refresh") onRefresh()
    }
  )

  return (
    <div ref={box} className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-border/70 p-2">
        <div className="flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-full bg-foreground/[0.04] px-2.5 focus-within:bg-foreground/[0.06]">
          <SearchIcon aria-hidden className="size-glyph shrink-0 text-muted-foreground/70" />
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => schedule(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return
              if (draft) {
                e.stopPropagation()
                clear()
              } else e.currentTarget.blur()
            }}
            placeholder={`Find file… (${modKey}P)`}
            aria-label="Find a file by name"
            className="w-full min-w-0 bg-transparent text-meta text-foreground outline-none placeholder:text-muted-foreground/70"
          />
          {draft && (
            <button type="button" aria-label="Clear filter" onClick={clear} className="text-muted-foreground hover:text-foreground">
              <XIcon aria-hidden className="size-glyph" />
            </button>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" tip={tree.hidden ? "Hide dotfiles" : "Show dotfiles"} aria-pressed={tree.hidden} onClick={onHidden}>
          {tree.hidden ? <EyeIcon /> : <EyeOffIcon />}
        </Button>
        <Button variant="ghost" size="icon-sm" tip="Fold all folders" onClick={() => onFold("")}>
          <ChevronsDownUpIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" tip="Read the tree and the change again" onClick={onRefresh}>
          <RefreshCwIcon />
        </Button>
      </div>

      {searching ? (
        <Sidebar.List
          empty={
            <div className="px-3 py-6 text-center text-meta text-muted-foreground">
              No files matching <span className="font-mono text-foreground">{draft.trim()}</span>
            </div>
          }
        >
          {(search?.hits ?? []).map((hit) => {
            const dir = hit.endsWith("/")
            const path = dir ? hit.slice(0, -1) : hit
            const name = path.split("/").pop() ?? path

            return (
              <Sidebar.Item
                key={hit}
                label={name}
                icon={dir ? <FolderIcon aria-hidden className="size-glyph shrink-0 text-muted-foreground/80" /> : fileIconFor(name)}
                meta={parentDir(path) || undefined}
                active={path === active}
                title={path}
                onClick={(event) => {
                  if (dir) {
                    onReveal(path)
                    clear()
                  } else onOpen(path, event.detail >= 2)
                }}
              />
            )
          })}
        </Sidebar.List>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Sidebar.Tree label={`${tree.project} files`}>
            <Branch dir="" depth={0} tree={tree} active={active} acts={{ onFold, onOpen }} />
          </Sidebar.Tree>
        </div>
      )}
    </div>
  )
}
