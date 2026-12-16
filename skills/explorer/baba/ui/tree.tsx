// The project's tree in the sidebar: a file-name filter (Ctrl/Cmd+P), a few utility toggles, and the lazy tree whose
// rows carry the three quiet marks (changed, kept, planned). A click opens a file, a double-click pins it; a directory
// unfolds. What is unfolded, the filter and the dotfiles are this browser tab's own: each directory is read by its own
// path. An Edit Mode port tells how many folders are open.
import { Suspense, useEffect, useRef, useState, type RefObject } from "react"
import { ChevronsDownUpIcon, EyeIcon, EyeOffIcon, FolderIcon, RefreshCwIcon, SearchIcon, XIcon } from "lucide-react"
import { Button, Sidebar, useInspector, useLive } from "babavoss/ui"
import { modKey } from "babavoss/ui"
import { fileIconFor, parentDir } from "./helpers.tsx"
import { Marks } from "./marks.tsx"
import type { Dir, Entry, Found } from "./types.ts"

type Acts = { folds: string[]; hidden: boolean; active: string | null; onFold: (path: string) => void; onOpen: (path: string, pin: boolean) => void }

const escaped = (path: string) => path.split("/").map(encodeURIComponent).join("/")
const dirAt = (dir: string, hidden: boolean) => `${hidden ? "/~all" : "/~dir"}${dir ? `/${escaped(dir)}` : ""}`

function Branch({ dir, depth, acts }: { dir: string; depth: number; acts: Acts }) {
  const { view: listing } = useLive<Dir>(dirAt(dir, acts.hidden))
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
            open={acts.folds.includes(entry.path)}
            onToggle={() => acts.onFold(entry.path)}
          >
            {acts.folds.includes(entry.path) && (
              <Suspense fallback={null}>
                <Branch dir={entry.path} depth={depth + 1} acts={acts} />
              </Suspense>
            )}
          </Sidebar.Group>
        ) : (
          <Sidebar.Item
            key={entry.path}
            label={entry.name}
            depth={depth}
            icon={fileIconFor(entry.name)}
            active={entry.path === acts.active}
            title={entry.symlink ? `${entry.path} (symlink)` : entry.path}
            meta={<Marks changed={entry.changed} kept={entry.kept} planned={entry.planned} />}
            onClick={(event) => acts.onOpen(entry.path, event.detail >= 2)}
          />
        )
      )}
    </>
  )
}

/** The names a filter finds, read at its own path. */
function Hits({ query, hidden, active, onOpen, onReveal }: { query: string; hidden: boolean; active: string | null; onOpen: Acts["onOpen"]; onReveal: (path: string) => void }) {
  const { view: found } = useLive<Found>(`${hidden ? "/~find-all" : "/~find"}/${escaped(query)}`)

  return (
    <Sidebar.List
      empty={
        <div className="px-3 py-6 text-center text-meta text-muted-foreground">
          No files matching <span className="font-mono text-foreground">{query}</span>
        </div>
      }
    >
      {(found?.hits ?? []).map((hit) => {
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
            onClick={(event) => (dir ? onReveal(path) : onOpen(path, event.detail >= 2))}
          />
        )
      })}
    </Sidebar.List>
  )
}

export function TreeSidebar({
  project,
  folds,
  hidden,
  query,
  active,
  inputRef,
  onFold,
  onFoldAll,
  onHidden,
  onQuery,
  onOpen,
  onReveal,
  onRefresh,
}: {
  project: string
  folds: string[]
  hidden: boolean
  query: string
  active: string | null
  inputRef: RefObject<HTMLInputElement | null>
  onFold: (path: string) => void
  onFoldAll: () => void
  onHidden: () => void
  onQuery: (query: string) => void
  onOpen: (path: string, pin: boolean) => void
  onReveal: (path: string) => void
  onRefresh: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState(query)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const searching = query.trim().length > 0

  useEffect(() => setDraft(query), [query])
  useEffect(() => () => clearTimeout(timer.current), [])

  const schedule = (next: string) => {
    setDraft(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => onQuery(next), 200)
  }
  const clear = () => {
    clearTimeout(timer.current)
    setDraft("")
    onQuery("")
  }

  useInspector(
    {
      id: "explorer-tree",
      name: "Tree",
      slot: "sidebar/tree",
      summary: searching ? `Filtering “${query.trim()}”` : project,
      facts: { Folders: folds.length },
      controls: [
        { id: "hidden", kind: "toggle", label: "Show dotfiles", value: hidden },
        { id: "fold", kind: "action", label: "Fold all", disabled: folds.length === 0 },
        { id: "refresh", kind: "action", label: "Read again" },
      ],
      element: box.current,
    },
    (control) => {
      if (control === "hidden") onHidden()
      else if (control === "fold") onFoldAll()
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
        <Button variant="ghost" size="icon-sm" tip={hidden ? "Hide dotfiles" : "Show dotfiles"} aria-pressed={hidden} onClick={onHidden}>
          {hidden ? <EyeIcon /> : <EyeOffIcon />}
        </Button>
        <Button variant="ghost" size="icon-sm" tip="Fold all folders" onClick={onFoldAll}>
          <ChevronsDownUpIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" tip="Read the tree and the change again" onClick={onRefresh}>
          <RefreshCwIcon />
        </Button>
      </div>

      <Suspense fallback={<div className="min-h-0 flex-1" />}>
        {searching ? (
          <Hits query={query.trim()} hidden={hidden} active={active} onOpen={onOpen} onReveal={onReveal} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <Sidebar.Tree label={`${project} files`}>
              <Branch dir="" depth={0} acts={{ folds, hidden, active, onFold, onOpen }} />
            </Sidebar.Tree>
          </div>
        )}
      </Suspense>
    </div>
  )
}
