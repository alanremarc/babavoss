// Read-only file reader: syntax-highlighted code with sticky line-number gutter, Shift+click line range selection,
// floating inline find-in-file (Ctrl/Cmd+F), Markdown & SVG rich previews, inline images, binary hex dump,
// read-only status footer, and an Edit Mode inspector port.
import { Component, Suspense, use, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { ArrowDownIcon, ArrowUpIcon, CaseSensitiveIcon, LockIcon, XIcon } from "lucide-react"
import { Button, cn, Content, useInspector } from "babavoss/kit"
import type { FileView } from "../src/disk.ts"
import { formatBytes } from "./helpers.tsx"
import { decorateLineMatches, findMatches, highlightLines, type FindMatch } from "./highlight.ts"
import type { MarkdownPreview as MarkdownPreviewOf } from "./markdown-preview.tsx"

export type ViewMode = "preview" | "code"

// The Markdown renderer is a third of the page's code and draws only a Markdown preview: it loads apart, when a preview
// first shows. React reads a promise marked settled at once, with no blank frame. Where its code
// is gone, the page was built before the surface's last build: a fresh page has it, so the page reloads, once a while.
type Markdown = typeof import("./markdown-preview.tsx")

const tracked = (promise: Promise<Markdown>): Promise<Markdown> => {
  Object.assign(promise, { status: "pending" })
  promise.then(
    (value) => Object.assign(promise, { status: "fulfilled", value }),
    (reason: unknown) => Object.assign(promise, { status: "rejected", reason })
  )

  return promise
}

let markdown: Promise<Markdown> | undefined

const drawnMarkdown = (): Promise<Markdown> => {
  if (markdown && (markdown as { status?: string }).status !== "rejected") return markdown
  markdown = tracked(
    import("./markdown-preview.tsx").catch((error: unknown) => {
      try {
        if (Date.now() - Number(sessionStorage.getItem("files.reloadedForCode") ?? 0) < 10_000) throw error
        sessionStorage.setItem("files.reloadedForCode", String(Date.now()))
      } catch {
        throw error
      }
      location.reload()

      return new Promise<never>(() => {})
    })
  )

  return markdown
}

function MarkdownPreview(props: Parameters<typeof MarkdownPreviewOf>[0]) {
  const { MarkdownPreview: Preview } = use(drawnMarkdown())

  return <Preview {...props} />
}

/** Where the renderer cannot load, the preview says why in its place, and the rest of the surface stands. */
class PreviewFailed extends Component<{ children: ReactNode }, { reason?: string }> {
  state: { reason?: string } = {}

  static getDerivedStateFromError(error: unknown) {
    return { reason: error instanceof Error ? error.message : String(error) }
  }

  render() {
    if (this.state.reason === undefined) return this.props.children

    return (
      <p role="alert" className="min-h-0 flex-1 p-6 text-sm text-muted-foreground">
        The Markdown preview could not load ({this.state.reason}). Switch to Code, or reload the page.
      </p>
    )
  }
}

type SelectionRange = {
  anchor: number
  focus: number
}

const encodeSvgDataUrl = (svg: string): string => {
  const bytes = new TextEncoder().encode(svg)
  let binary = ""

  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)

  return `data:image/svg+xml;base64,${btoa(binary)}`
}

export function CodeViewer({
  file,
  relPath,
  viewMode,
  onViewMode,
  wrap,
  onToggleWrap,
  findOpen,
  onFindOpen,
  onRefresh,
}: {
  file: FileView
  relPath: string
  viewMode: ViewMode
  onViewMode?: (next: ViewMode) => void
  wrap: boolean
  onToggleWrap?: () => void
  findOpen: boolean
  onFindOpen: (open: boolean) => void
  onRefresh?: () => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const findInputRef = useRef<HTMLInputElement>(null)
  const [selection, setSelection] = useState<SelectionRange | null>(null)
  const [findQuery, setFindQuery] = useState("")
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [activeMatch, setActiveMatch] = useState(0)
  const [imageDims, setImageDims] = useState<{ w: number; h: number } | null>(null)

  useEffect(() => {
    setSelection(null)
    setActiveMatch(0)
    setImageDims(null)
    scrollRef.current?.scrollTo({ top: 0, left: 0 })
  }, [file.path])

  useEffect(() => {
    if (findOpen) {
      requestAnimationFrame(() => {
        findInputRef.current?.focus()
        findInputRef.current?.select()
      })
    }
  }, [findOpen])

  // A file read again whole is drawn again only where its text or language changed.
  const text = file.kind === "text" ? file.content : undefined
  const language = file.kind === "text" ? file.language : ""

  const plainLines = useMemo(() => (text === undefined ? [] : text.replace(/\r\n/g, "\n").split("\n")), [text])

  const highlightedLines = useMemo(() => (text === undefined ? [] : highlightLines(text, language)), [text, language])

  const matches = useMemo<FindMatch[]>(() => {
    if (file.kind !== "text" || !findOpen || !findQuery) return []

    return findMatches(plainLines, findQuery, caseSensitive)
  }, [file.kind, findOpen, findQuery, plainLines, caseSensitive])

  const matchesByLine = useMemo(() => {
    const map = new Map<number, FindMatch[]>()

    for (const m of matches) {
      const list = map.get(m.line)

      if (list) list.push(m)
      else map.set(m.line, [m])
    }

    return map
  }, [matches])

  useEffect(() => {
    if (matches.length === 0) {
      setActiveMatch(0)

      return
    }
    if (activeMatch >= matches.length) setActiveMatch(0)
  }, [matches.length, activeMatch])

  useEffect(() => {
    if (!findOpen || matches.length === 0) return

    const el = scrollRef.current?.querySelector<HTMLElement>(`mark[data-match="${activeMatch}"]`)

    el?.scrollIntoView({ block: "center", inline: "nearest" })
  }, [activeMatch, findOpen, matches])

  const stepMatch = (delta: number) => {
    if (matches.length === 0) return
    setActiveMatch((cur) => (cur + delta + matches.length) % matches.length)
  }

  const selStart = selection ? Math.min(selection.anchor, selection.focus) : null
  const selEnd = selection ? Math.max(selection.anchor, selection.focus) : null

  useInspector(
    {
      id: "files-reader",
      name: "File Reader",
      slot: "content/viewer",
      status: file.kind === "error" ? "error" : file.kind === "too-large" ? "warn" : undefined,
      summary: relPath,
      facts: {
        Type: file.kind === "text" ? file.languageLabel : file.kind,
        ...("size" in file && { Size: formatBytes(file.size) }),
        ...(file.kind === "text" && { Lines: plainLines.length }),
      },
      controls: [
        ...(file.kind === "text" && file.previewable && onViewMode
          ? [
              {
                id: "view",
                kind: "select" as const,
                label: "View",
                value: viewMode,
                options: [
                  { value: "preview", label: "Preview" },
                  { value: "code", label: "Code" },
                ],
              },
            ]
          : []),
        ...(file.kind === "text" && onToggleWrap ? [{ id: "wrap", kind: "toggle" as const, label: "Word wrap", value: wrap }] : []),
        ...(onRefresh ? [{ id: "refresh", kind: "action" as const, label: "Reload" }] : []),
      ],
      element: rootRef.current,
    },
    (controlId, value) => {
      if (controlId === "view" && (value === "preview" || value === "code")) onViewMode?.(value)
      else if (controlId === "wrap") onToggleWrap?.()
      else if (controlId === "refresh") onRefresh?.()
    }
  )

  if (file.kind === "error") {
    return (
      <div ref={rootRef} className="flex min-h-0 flex-1 flex-col">
        <Content.Error title={`Could not read ${file.name}`} message={file.message} />
      </div>
    )
  }

  if (file.kind === "too-large") {
    return (
      <div ref={rootRef} className="flex min-h-0 flex-1 flex-col">
        <Content.Empty>
          <p className="text-body font-medium text-foreground">{file.name} is too large to preview</p>
          <p className="mt-1 text-meta">
            {formatBytes(file.size)} exceeds the {formatBytes(file.limitBytes)} read-only cap.
          </p>
        </Content.Empty>
      </div>
    )
  }

  if (file.kind === "image") {
    return (
      <div ref={rootRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="files-checkerboard flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
          <img
            src={file.dataUrl}
            alt={file.name}
            onLoad={(e) => setImageDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="max-h-full max-w-full rounded-md border bg-background/40 object-contain shadow-xs"
          />
        </div>
        <StatusFooter
          left={
            <>
              <span>{file.mime}</span>
              {imageDims && (
                <span className="tabular-nums">
                  {imageDims.w} × {imageDims.h}
                </span>
              )}
              <span className="tabular-nums">{formatBytes(file.size)}</span>
            </>
          }
        />
      </div>
    )
  }

  if (file.kind === "binary") {
    return (
      <div ref={rootRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="min-h-0 flex-1 overflow-auto p-4">
          <div className="mx-auto max-w-3xl rounded-md border bg-muted/30 p-3">
            <div className="mb-2 flex items-center justify-between gap-2 text-meta text-muted-foreground">
              <span className="font-medium text-foreground">Binary file — first 256 bytes</span>
              <span className="font-mono tabular-nums">{formatBytes(file.size)}</span>
            </div>
            <pre className="overflow-x-auto font-mono text-meta leading-relaxed text-foreground/90">{file.hexPreview}</pre>
          </div>
        </div>
        <StatusFooter
          left={
            <>
              <span>Binary</span>
              <span className="tabular-nums">{formatBytes(file.size)}</span>
            </>
          }
        />
      </div>
    )
  }

  if (file.previewable === "markdown" && viewMode === "preview") {
    return (
      <div ref={rootRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Until the renderer is in, the file's own text shows, so the preview is never blank. */}
        <PreviewFailed key={relPath}>
          <Suspense
            fallback={<pre className="min-h-0 flex-1 overflow-auto p-6 font-mono text-sm whitespace-pre-wrap text-muted-foreground">{file.content}</pre>}
          >
            <MarkdownPreview
              name={file.name}
              relPath={relPath}
              lines={file.lines}
              sizeLabel={formatBytes(file.size)}
              content={file.content}
            />
          </Suspense>
        </PreviewFailed>
        <StatusFooter
          left={
            <>
              <span>Markdown preview</span>
              <span className="tabular-nums">{file.lines.toLocaleString()} lines</span>
              <span className="tabular-nums">{formatBytes(file.size)}</span>
            </>
          }
        />
      </div>
    )
  }

  if (file.previewable === "svg" && viewMode === "preview") {
    return (
      <div ref={rootRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="files-checkerboard flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
          <img
            src={encodeSvgDataUrl(file.content)}
            alt={file.name}
            className="max-h-full max-w-full rounded-md border bg-background/40 object-contain p-4 shadow-xs"
          />
        </div>
        <StatusFooter
          left={
            <>
              <span>SVG preview</span>
              <span className="tabular-nums">{formatBytes(file.size)}</span>
            </>
          }
        />
      </div>
    )
  }

  const gutterDigits = Math.max(2, String(highlightedLines.length).length)
  const gutterWidth = `${Math.max(2.75, gutterDigits * 0.62 + 1.5)}rem`

  return (
    <div ref={rootRef} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {file.truncated && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-muted/50 px-3 py-1 text-meta text-muted-foreground">
          <span>
            Showing the first {formatBytes(512 * 1024)} of {formatBytes(file.size)} (read-only cap).
          </span>
        </div>
      )}

      {findOpen && (
        <div
          role="search"
          aria-label="Find in file"
          className="absolute top-2 right-3 z-20 flex items-center gap-1 rounded-md border bg-popover/95 px-2 py-1 shadow-sm backdrop-blur-xs"
        >
          <input
            ref={findInputRef}
            type="text"
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value)
              setActiveMatch(0)
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation()
                onFindOpen(false)
              } else if (e.key === "Enter") {
                e.preventDefault()
                stepMatch(e.shiftKey ? -1 : 1)
              }
            }}
            placeholder="Find in file…"
            aria-label="Find query"
            className="h-5 w-40 bg-transparent text-meta text-foreground outline-none placeholder:text-muted-foreground/70"
          />
          <span className="min-w-12 text-right font-mono text-badge text-muted-foreground tabular-nums">
            {findQuery ? (matches.length > 0 ? `${activeMatch + 1}/${matches.length}` : "0/0") : ""}
          </span>
          <Button
            variant={caseSensitive ? "secondary" : "ghost"}
            size="icon-sm"
            tip="Match case"
            aria-pressed={caseSensitive}
            onClick={() => setCaseSensitive((was) => !was)}
          >
            <CaseSensitiveIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" tip="Previous match" disabled={matches.length === 0} onClick={() => stepMatch(-1)}>
            <ArrowUpIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" tip="Next match" disabled={matches.length === 0} onClick={() => stepMatch(1)}>
            <ArrowDownIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" tip="Close find (Esc)" onClick={() => onFindOpen(false)}>
            <XIcon />
          </Button>
        </div>
      )}

      <div ref={scrollRef} className="files-code-scroll min-h-0 flex-1 overflow-auto">
        <div
          className={cn("files-code-table", wrap ? "is-wrap" : "is-nowrap")}
          style={{ "--files-gutter": gutterWidth, tabSize: file.tabSize } as CSSProperties}
        >
          {highlightedLines.map((html, idx) => {
            const lineNum = idx + 1
            const selected = selStart !== null && selEnd !== null && lineNum >= selStart && lineNum <= selEnd
            const lineMatches = matchesByLine.get(lineNum)
            const rendered = lineMatches ? decorateLineMatches(html, lineMatches, activeMatch) : html

            return (
              <div key={lineNum} className={cn("files-code-row", selected && "is-selected")}>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={`Select line ${lineNum}`}
                  onClick={(event) => {
                    if (event.shiftKey && selection) {
                      setSelection({ anchor: selection.anchor, focus: lineNum })
                    } else if (selStart === lineNum && selEnd === lineNum) {
                      setSelection(null)
                    } else {
                      setSelection({ anchor: lineNum, focus: lineNum })
                    }
                  }}
                  className="files-gutter-cell"
                >
                  {lineNum}
                </button>
                <div className="files-line-cell" dangerouslySetInnerHTML={{ __html: rendered || "\u200b" }} />
              </div>
            )
          })}
        </div>
      </div>

      <StatusFooter
        left={
          <>
            <span>{file.languageLabel}</span>
            <span className="tabular-nums">{file.lines.toLocaleString()} lines</span>
            <span className="tabular-nums">{formatBytes(file.size)}</span>
            {selStart !== null && selEnd !== null && (
              <span className="text-foreground tabular-nums">
                {selStart === selEnd ? `Ln ${selStart}` : `Ln ${selStart}–${selEnd} (${selEnd - selStart + 1})`}
              </span>
            )}
          </>
        }
      />
    </div>
  )
}

function StatusFooter({ left }: { left: React.ReactNode }) {
  return (
    <footer className="flex h-6 shrink-0 items-center justify-between gap-3 border-t bg-muted/20 px-3 font-mono text-badge text-muted-foreground select-none">
      <div className="flex min-w-0 items-center gap-3 truncate">{left}</div>
      <span className="inline-flex shrink-0 items-center gap-1 text-muted-foreground/80">
        <LockIcon aria-hidden className="size-2.5" />
        Read-only
      </span>
    </footer>
  )
}
