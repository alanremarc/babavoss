// Inline keyboard-first Project Picker: smart repo/worktree discovery, fuzzy search, live path completion, breadcrumb browser, and native OS dialog

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import {
  CheckIcon,
  ChevronRightIcon,
  CornerDownLeftIcon,
  FolderGit2Icon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  FolderTreeIcon,
  GitBranchIcon,
  Loader2Icon,
  SearchIcon,
  XIcon,
} from "lucide-react"
import { Button, cn } from "babavoss/ui"
import type {
  ApiFsBrowseResponse,
  ApiFsDiscoverResponse,
  ApiFsPickResponse,
  ApiProjectSummary,
  FsDirectoryEntry,
} from "../sdk/contracts/index.ts"
import type { HostApi } from "./host-connection.ts"
import { WorkspaceAvatar } from "./icons.tsx"
import { plural, RING } from "./skills/parts.tsx"

interface FuzzyMatch {
  readonly score: number
  readonly indices: readonly number[]
}

function fuzzyScore(query: string, text: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase()

  if (!q) {
    return { score: 0, indices: [] }
  }
  const t = text.toLowerCase()
  const indices: number[] = []
  let qi = 0
  let score = 0
  let streak = 0

  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      indices.push(ti)
      streak += 1
      const prev = ti > 0 ? t[ti - 1] : ""
      const isBoundary = ti === 0 || prev === "/" || prev === "-" || prev === "_" || prev === " " || prev === "."
      score += 10 + streak * 4 + (isBoundary ? 12 : 0) + (ti === qi ? 6 : 0)
      qi += 1
    } else {
      streak = 0
    }
  }

  if (qi < q.length) {
    return null
  }

  // Prefer tighter matches over long noisy paths
  return { score: score - (text.length - q.length) * 0.15, indices }
}

function HighlightedText({ text, indices }: { readonly text: string; readonly indices: readonly number[] }) {
  if (indices.length === 0) {
    return <>{text}</>
  }
  const set = new Set(indices)
  const nodes: ReactNode[] = []
  let buf = ""
  let inHit = false

  const flush = (key: number) => {
    if (!buf) {
      return
    }
    nodes.push(
      inHit ? (
        <mark key={key} className="rounded-xs bg-primary/18 px-0 text-foreground font-semibold">
          {buf}
        </mark>
      ) : (
        <span key={key}>{buf}</span>
      ),
    )
    buf = ""
  }

  for (let i = 0; i < text.length; i++) {
    const hit = set.has(i)

    if (hit !== inHit) {
      flush(i)
      inHit = hit
    }
    buf += text[i]
  }
  flush(text.length)

  return <>{nodes}</>
}

function isPathQuery(raw: string): boolean {
  const s = raw.trim()

  return s.startsWith("/") || s.startsWith("~") || s.startsWith("./") || s.startsWith("../")
}

function entryMeta(entry: FsDirectoryEntry): string {
  const parts: string[] = []

  if (entry.babaCount > 0) {
    parts.push(plural(entry.babaCount, "skill"))
  } else if (entry.skillCount > 0) {
    parts.push(plural(entry.skillCount, "skill"))
  }
  if (entry.isWorktree) {
    parts.push("worktree")
  } else if (entry.isGit && parts.length === 0) {
    parts.push("git")
  }

  return parts.join(" · ")
}

export function ProjectPicker({
  api,
  existingProjects,
  initialQuery = "",
  autoFocus = true,
  canClose = true,
  fullHeight = false,
  className,
  onSelectExisting,
  onAdded,
  onClose,
}: {
  readonly api: HostApi
  readonly existingProjects: readonly ApiProjectSummary[]
  readonly initialQuery?: string
  readonly autoFocus?: boolean
  readonly canClose?: boolean
  readonly fullHeight?: boolean
  readonly className?: string
  readonly onSelectExisting: (project: ApiProjectSummary) => void
  readonly onAdded: (project: ApiProjectSummary) => void
  readonly onClose?: () => void
}) {
  const [query, setQuery] = useState(initialQuery)
  const [browseForced, setBrowseForced] = useState(false)
  const [discovered, setDiscovered] = useState<ApiFsDiscoverResponse | null>(null)
  const [discoverLoading, setDiscoverLoading] = useState(true)
  const [browse, setBrowse] = useState<ApiFsBrowseResponse | null>(null)
  const [browseLoading, setBrowseLoading] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [submittingPath, setSubmittingPath] = useState<string | null>(null)
  const [pickingNative, setPickingNative] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const browseSeqRef = useRef(0)

  const browseMode = browseForced || isPathQuery(query)

  const existingByPath = useMemo(() => {
    const map = new Map<string, ApiProjectSummary>()

    for (const p of existingProjects) {
      map.set(p.path, p)
    }

    return map
  }, [existingProjects])

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus()
    }
  }, [autoFocus])

  // Load discovered local repos/worktrees once when picker mounts
  useEffect(() => {
    let cancelled = false
    setDiscoverLoading(true)

    void api<ApiFsDiscoverResponse & { error?: unknown }>("/__api/fs/discover")
      .then((res) => {
        if (!cancelled && res && typeof res === "object" && !("error" in res) && Array.isArray(res.projects)) {
          setDiscovered(res)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setDiscoverLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [api])

  // Fetch directory entries whenever browse mode is active or path query changes
  const fetchBrowse = useCallback(
    async (rawPath: string) => {
      const seq = browseSeqRef.current + 1
      browseSeqRef.current = seq
      setBrowseLoading(true)
      try {
        const q = rawPath.trim() ? `?path=${encodeURIComponent(rawPath.trim())}` : ""
        const res = await api<ApiFsBrowseResponse & { error?: unknown }>(`/__api/fs/browse${q}`)

        if (browseSeqRef.current === seq && res && typeof res === "object" && !("error" in res) && Array.isArray(res.entries)) {
          setBrowse(res)
        }
      } catch {
        // Ignore transient browse errors
      } finally {
        if (browseSeqRef.current === seq) {
          setBrowseLoading(false)
        }
      }
    },
    [api],
  )

  useEffect(() => {
    if (!browseMode) {
      return
    }
    const target = isPathQuery(query) ? query : (browse?.dir ?? "~")
    const timer = setTimeout(() => {
      void fetchBrowse(target)
    }, isPathQuery(query) ? 70 : 0)

    return () => clearTimeout(timer)
  }, [browseMode, query, fetchBrowse])

  const filteredDiscovered = useMemo(() => {
    const items = discovered?.projects ?? []
    const q = query.trim()

    if (!q) {
      return items.map((entry) => ({
        entry,
        nameIndices: [] as readonly number[],
        pathIndices: [] as readonly number[],
      }))
    }

    const scored: Array<{
      entry: FsDirectoryEntry
      score: number
      nameIndices: readonly number[]
      pathIndices: readonly number[]
    }> = []

    for (const entry of items) {
      const nameHit = fuzzyScore(q, entry.name)
      const pathHit = fuzzyScore(q, entry.displayPath)
      const branchHit = entry.branch ? fuzzyScore(q, entry.branch) : null

      if (!nameHit && !pathHit && !branchHit) {
        continue
      }
      const bestScore = Math.max(
        nameHit ? nameHit.score + 20 : -Infinity,
        pathHit ? pathHit.score : -Infinity,
        branchHit ? branchHit.score + 5 : -Infinity,
      )
      scored.push({
        entry,
        score: bestScore,
        nameIndices: nameHit?.indices ?? [],
        pathIndices: !nameHit && pathHit ? pathHit.indices : [],
      })
    }

    scored.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))

    return scored
  }, [discovered, query])

  const browseEntries = browse?.entries ?? []
  const visibleCount = browseMode ? browseEntries.length : filteredDiscovered.length

  useEffect(() => {
    setActiveIndex(0)
  }, [query, browseMode, browse?.dir])

  useEffect(() => {
    if (activeIndex >= visibleCount && visibleCount > 0) {
      setActiveIndex(visibleCount - 1)
    }
  }, [activeIndex, visibleCount])

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-picker-idx="${activeIndex}"]`)
    el?.scrollIntoView({ block: "nearest" })
  }, [activeIndex])

  const commitPath = useCallback(
    async (targetPath: string, friendlyName?: string) => {
      const existing = existingByPath.get(targetPath)

      if (existing) {
        onSelectExisting(existing)

        return
      }
      setSubmittingPath(targetPath)
      setError(null)
      try {
        const created = await api<ApiProjectSummary & { error?: { message: string } }>("/__api/projects", {
          method: "POST",
          body: JSON.stringify({ path: targetPath, ...(friendlyName ? { name: friendlyName } : {}) }),
        })
        if (created.error) {
          setError(created.error.message)
        } else {
          onAdded(created)
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setSubmittingPath(null)
      }
    },
    [api, existingByPath, onAdded, onSelectExisting],
  )

  const enterDirectory = useCallback(
    (entryPath: string, displayPath: string) => {
      setBrowseForced(true)
      setError(null)
      const nextText = displayPath === "/" ? "/" : `${displayPath.replace(/\/+$/, "")}/`
      setQuery(nextText)
      void fetchBrowse(entryPath)
      inputRef.current?.focus()
    },
    [fetchBrowse],
  )

  const goParentDirectory = useCallback(() => {
    if (!browse?.parentDir) {
      return
    }
    const home = browse.homeDir
    const parent = browse.parentDir
    const display =
      parent === home
        ? "~/"
        : parent.startsWith(`${home}/`)
          ? `~${parent.slice(home.length)}/`
          : parent === "/"
            ? "/"
            : `${parent}/`
    setBrowseForced(true)
    setQuery(display)
    void fetchBrowse(parent)
  }, [browse, fetchBrowse])

  const handleNativePick = useCallback(async () => {
    setPickingNative(true)
    setError(null)
    try {
      const res = await api<ApiFsPickResponse & { error?: { message: string } }>("/__api/fs/pick", {
        method: "POST",
        headers: { "x-baba-consent": "user-confirmed" },
        body: JSON.stringify({ startDir: browse?.dir }),
      })

      if (res.error) {
        setError(res.error.message)

        return
      }
      if (!res.supported) {
        setError(res.message ?? "Native OS folder picker is unavailable")

        return
      }
      if (res.path) {
        await commitPath(res.path)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setPickingNative(false)
    }
  }, [api, browse?.dir, commitPath])

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      if (query) {
        e.preventDefault()
        e.stopPropagation()
        setQuery("")
        setBrowseForced(false)
      } else if (browseForced) {
        e.preventDefault()
        e.stopPropagation()
        setBrowseForced(false)
      } else if (canClose && onClose) {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }

      return
    }

    if (e.key === "ArrowDown") {
      if (visibleCount > 0) {
        e.preventDefault()
        setActiveIndex((cur) => (cur + 1) % visibleCount)
      }

      return
    }

    if (e.key === "ArrowUp") {
      if (visibleCount > 0) {
        e.preventDefault()
        setActiveIndex((cur) => (cur - 1 + visibleCount) % visibleCount)
      }

      return
    }

    if (e.key === "Tab" || (e.key === "ArrowRight" && browseMode && inputRef.current?.selectionStart === query.length)) {
      if (browseMode) {
        const chosen = browseEntries[activeIndex]

        if (chosen) {
          e.preventDefault()
          enterDirectory(chosen.path, chosen.displayPath)
        }
      } else {
        const chosen = filteredDiscovered[activeIndex]?.entry

        if (chosen) {
          e.preventDefault()
          enterDirectory(chosen.path, chosen.displayPath)
        }
      }

      return
    }

    if (e.key === "ArrowLeft" && browseMode && inputRef.current?.selectionStart === 0 && browse?.parentDir) {
      e.preventDefault()
      goParentDirectory()

      return
    }

    if (e.key === "Enter") {
      e.preventDefault()

      if (browseMode) {
        if ((e.metaKey || e.ctrlKey) && browse?.exists && browse.dir) {
          void commitPath(browse.dir)

          return
        }
        const chosen = browseEntries[activeIndex]

        if (chosen) {
          void commitPath(chosen.path, chosen.name)

          return
        }
        if (browse?.exists && browse.dir) {
          void commitPath(browse.dir, browse.current?.name)

          return
        }
        if (query.trim()) {
          void commitPath(query.trim())
        }

        return
      }

      const chosen = filteredDiscovered[activeIndex]?.entry

      if (chosen) {
        void commitPath(chosen.path, chosen.name)
      } else if (query.trim()) {
        void commitPath(query.trim())
      }
    }
  }

  return (
    <div
      data-slot="project-picker"
      className={cn(
        "flex flex-col overflow-hidden rounded-lg border border-border/80 bg-foreground/[0.02]",
        fullHeight && "min-h-0 flex-1",
        className,
      )}
    >
      {/* Unified search + path input */}
      <div className="flex items-center gap-2 border-b border-border/60 px-2.5 py-1.5">
        {browseMode ? (
          <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        ) : (
          <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <input
          ref={inputRef}
          type="text"
          value={query}
          spellCheck={false}
          autoComplete="off"
          aria-label="Search workspaces or enter directory path"
          placeholder={browseMode ? "~/Work/… (Tab to complete, Enter to add)" : "Search workspaces or type ~/path…"}
          onChange={(e) => {
            setQuery(e.target.value)
            setError(null)
          }}
          onKeyDown={handleKeyDown}
          className="h-6 min-w-0 flex-1 bg-transparent font-mono text-meta text-foreground placeholder:text-muted-foreground/70 outline-none"
        />

        {(discoverLoading && !browseMode) || (browseLoading && browseMode) ? (
          <Loader2Icon className="size-3 shrink-0 animate-spin text-muted-foreground" aria-hidden />
        ) : query ? (
          <button
            type="button"
            aria-label="Clear query"
            onClick={() => {
              setQuery("")
              setBrowseForced(false)
              setError(null)
              inputRef.current?.focus()
            }}
            className={cn("inline-flex cursor-pointer items-center rounded p-0.5 text-muted-foreground hover:text-foreground", RING)}
          >
            <XIcon className="size-3" />
          </button>
        ) : null}

        <div className="flex shrink-0 items-center gap-0.5 border-l border-border/60 pl-1.5">
          <Button
            type="button"
            size="xs"
            variant={browseMode ? "secondary" : "ghost"}
            tip={browseMode ? "Back to detected repos" : "Browse folders"}
            onClick={() => {
              if (browseMode) {
                setBrowseForced(false)
                if (isPathQuery(query)) {
                  setQuery("")
                }
              } else {
                setBrowseForced(true)
              }
              inputRef.current?.focus()
            }}
            className="h-6 gap-1 px-1.5 font-mono text-badge"
          >
            <FolderTreeIcon className="size-3" aria-hidden />
            <span>Browse</span>
          </Button>

          {discovered?.nativePickerSupported && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={pickingNative}
              tip="Open OS folder chooser"
              onClick={() => void handleNativePick()}
              className="h-6 gap-1 px-1.5 font-mono text-badge text-muted-foreground hover:text-foreground"
            >
              <FolderOpenIcon className="size-3" aria-hidden />
              <span>{pickingNative ? "Opening…" : "System"}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Breadcrumbs + Add Current Folder bar when browsing directories */}
      {browseMode && browse && (
        <div className="flex items-center justify-between gap-2 border-b border-border/50 bg-foreground/[0.015] px-2.5 py-1">
          <nav aria-label="Folder breadcrumbs" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto font-mono text-badge text-muted-foreground">
            {browse.breadcrumbs.map((crumb, idx) => {
              const isLast = idx === browse.breadcrumbs.length - 1

              return (
                <span key={crumb.path} className="inline-flex shrink-0 items-center gap-0.5">
                  {idx > 0 && <ChevronRightIcon className="size-2.5 opacity-50" aria-hidden />}
                  <button
                    type="button"
                    onClick={() => {
                      const display =
                        crumb.path === browse.homeDir
                          ? "~/"
                          : crumb.path.startsWith(`${browse.homeDir}/`)
                            ? `~${crumb.path.slice(browse.homeDir.length)}/`
                            : crumb.path === "/"
                              ? "/"
                              : `${crumb.path}/`
                      setQuery(display)
                      void fetchBrowse(crumb.path)
                      inputRef.current?.focus()
                    }}
                    className={cn(
                      "cursor-pointer rounded px-1 py-0.5 transition-colors hover:bg-foreground/[0.06] hover:text-foreground",
                      isLast && "font-medium text-foreground",
                      RING,
                    )}
                  >
                    {crumb.label}
                  </button>
                </span>
              )
            })}
          </nav>

          {browse.exists && browse.current && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={submittingPath !== null}
              onClick={() => void commitPath(browse.current!.path, browse.current!.name)}
              className="h-5 shrink-0 gap-1 px-1.5 font-mono text-badge text-primary hover:text-primary"
            >
              <FolderPlusIcon className="size-3" aria-hidden />
              <span>Add {browse.current.name}</span>
            </Button>
          )}
        </div>
      )}

      {error && (
        <div className="border-b border-destructive/20 bg-destructive/8 px-2.5 py-1.5 text-meta text-destructive">
          {error}
        </div>
      )}

      {/* Results list */}
      <div
        ref={listRef}
        role="listbox"
        className={cn("overflow-y-auto p-1", fullHeight ? "min-h-0 flex-1" : "max-h-64")}
      >
        {browseMode ? (
          <>
            {browse?.parentDir && (
              <button
                type="button"
                onClick={goParentDirectory}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-start font-mono text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
              >
                <FolderIcon className="size-3.5 shrink-0 opacity-60" aria-hidden />
                <span>..</span>
                <span className="ml-auto text-badge opacity-60">parent</span>
              </button>
            )}

            {browse && !browse.exists ? (
              <p className="px-2 py-3 text-meta text-muted-foreground">
                No directory matching <code className="font-mono">{browse.displayDir}</code>.
              </p>
            ) : browseEntries.length === 0 && !browseLoading ? (
              <p className="px-2 py-3 text-meta text-muted-foreground">
                {browse?.prefix
                  ? `No folders starting with "${browse.prefix}" in ${browse.displayDir}.`
                  : `No subdirectories in ${browse?.displayDir ?? "this folder"}.`}
              </p>
            ) : (
              browseEntries.map((entry, idx) => {
                const isActive = idx === activeIndex
                const already = existingByPath.has(entry.path)
                const meta = entryMeta(entry)
                const isBusy = submittingPath === entry.path

                return (
                  <div
                    key={entry.path}
                    role="option"
                    aria-selected={isActive}
                    data-picker-idx={idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={cn(
                      "group relative flex items-center rounded-md transition-colors",
                      isActive ? "bg-foreground/[0.06]" : "hover:bg-foreground/[0.04]",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => enterDirectory(entry.path, entry.displayPath)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start outline-none"
                    >
                      {entry.isGit ? (
                        <FolderGit2Icon className="size-3.5 shrink-0 text-primary/80" aria-hidden />
                      ) : (
                        <FolderIcon className="size-3.5 shrink-0 text-muted-foreground/80" aria-hidden />
                      )}
                      <span className="truncate text-body font-medium text-foreground">{entry.name}</span>
                      {entry.branch && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-badge text-muted-foreground">
                          <GitBranchIcon className="size-2.5 opacity-70" aria-hidden />
                          <span className="max-w-28 truncate">{entry.branch}</span>
                        </span>
                      )}
                      {already && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-badge text-success">
                          <CheckIcon className="size-2.5" aria-hidden />
                          <span>added</span>
                        </span>
                      )}
                      {meta && (
                        <span className="ml-auto shrink-0 font-mono text-badge text-muted-foreground tabular-nums">
                          {meta}
                        </span>
                      )}
                      <span aria-hidden className="w-14 shrink-0" />
                    </button>

                    <span className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={submittingPath !== null}
                        onClick={() => void commitPath(entry.path, entry.name)}
                        className={cn(
                          "h-5 px-1.5 font-mono text-badge transition-opacity",
                          isActive ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                        )}
                      >
                        {isBusy ? "…" : already ? "Select" : "Add"}
                      </Button>
                      <button
                        type="button"
                        aria-label={`Open folder ${entry.name}`}
                        onClick={() => enterDirectory(entry.path, entry.displayPath)}
                        className={cn(
                          "inline-flex cursor-pointer items-center rounded p-0.5 text-muted-foreground/70 hover:text-foreground",
                          RING,
                        )}
                      >
                        <ChevronRightIcon className="size-3" />
                      </button>
                    </span>
                  </div>
                )
              })
            )}
          </>
        ) : filteredDiscovered.length === 0 ? (
          <div className="flex flex-col gap-1 px-2 py-3 text-meta text-muted-foreground">
            {discoverLoading ? (
              <span>Scanning local workspaces…</span>
            ) : query.trim() ? (
              <span>
                No detected repos match <code className="font-mono">{query}</code>. Type a path starting with{" "}
                <code className="font-mono">~/</code> or click <strong className="font-medium text-foreground">Browse</strong>.
              </span>
            ) : (
              <span>
                No local git repos detected in standard folders. Type <code className="font-mono">~/</code> or click{" "}
                <strong className="font-medium text-foreground">Browse</strong> to pick any directory.
              </span>
            )}
          </div>
        ) : (
          filteredDiscovered.map(({ entry, nameIndices, pathIndices }, idx) => {
            const isActive = idx === activeIndex
            const already = existingByPath.has(entry.path)
            const meta = entryMeta(entry)
            const isBusy = submittingPath === entry.path

            return (
              <div
                key={entry.path}
                role="option"
                aria-selected={isActive}
                data-picker-idx={idx}
                onMouseEnter={() => setActiveIndex(idx)}
                className={cn(
                  "group relative flex items-center rounded-md transition-colors",
                  isActive ? "bg-foreground/[0.06]" : "hover:bg-foreground/[0.04]",
                )}
              >
                <button
                  type="button"
                  disabled={submittingPath !== null}
                  onClick={() => void commitPath(entry.path, entry.name)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-start outline-none"
                >
                  <span
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-[4px]",
                      already
                        ? "bg-primary/15 text-primary"
                        : "bg-foreground/[0.06] text-muted-foreground group-hover:text-foreground",
                    )}
                  >
                    <WorkspaceAvatar name={entry.name} className="bg-transparent text-[9px] text-inherit" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="inline-flex items-baseline gap-2">
                      <span className="truncate text-body font-medium text-foreground">
                        <HighlightedText text={entry.name} indices={nameIndices} />
                      </span>
                      {entry.branch && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-badge text-muted-foreground">
                          <GitBranchIcon className="size-2.5 opacity-70" aria-hidden />
                          <span className="max-w-32 truncate">{entry.branch}</span>
                        </span>
                      )}
                      {already && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-badge text-success">
                          <CheckIcon className="size-2.5" aria-hidden />
                          <span>added</span>
                        </span>
                      )}
                    </span>
                    <span className="truncate font-mono text-meta text-muted-foreground" title={entry.path}>
                      <HighlightedText text={entry.displayPath} indices={pathIndices} />
                    </span>
                  </span>
                  {meta && (
                    <span className="shrink-0 font-mono text-badge text-muted-foreground tabular-nums">
                      {meta}
                    </span>
                  )}
                  <span aria-hidden className="w-6 shrink-0" />
                </button>

                <span
                  aria-hidden
                  className={cn(
                    "pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground transition-opacity",
                    isActive ? "opacity-90" : "opacity-0",
                  )}
                >
                  {isBusy ? <Loader2Icon className="size-3 animate-spin" /> : <CornerDownLeftIcon className="size-3" />}
                </span>
              </div>
            )
          })
        )}
      </div>

      {/* Quiet keyboard hints footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 px-2.5 py-1 font-mono text-[11px] text-muted-foreground/70">
        <span>
          {browseMode
            ? "↑↓ move · ⇥/→ open · ← up · ↵ add"
            : `${filteredDiscovered.length} detected · ↑↓ move · ↵ add · ⇥ browse`}
        </span>
        {canClose && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer hover:text-foreground"
          >
            esc close
          </button>
        )}
      </div>
    </div>
  )
}
