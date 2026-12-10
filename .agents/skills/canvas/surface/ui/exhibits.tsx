// Studio-paper interactive exhibit renderers for Canvas: pure cotton-paper sheets with zero window-chrome headers
// and subtle comprehension-aiding interactions (unified/split diff with pencil line-bookmarking, click-to-sort tables,
// side-by-side/flip contrasts, step-by-step causal sequence walkthroughs, and mounted image/SVG proofs).
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { cn } from "babavoss/kit/index.ts"
import { frameSandbox } from "../document.ts"

/** Focus-gated sandboxed HTML exhibit: passes wheel/pointer through to the wall until focused, hiding scrollbars
 *  and showing the paper fadeout footer whenever content overflows vertically. */
export function HtmlExhibit({
  title,
  srcDoc,
  focused,
  dragging = false,
}: {
  title: string
  srcDoc: string
  focused: boolean
  dragging?: boolean
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [moreBelow, setMoreBelow] = useState(false)

  const syncFrame = useCallback(() => {
    const iframe = iframeRef.current

    if (!iframe) return
    try {
      const doc = iframe.contentDocument

      if (!doc?.documentElement) return
      doc.documentElement.style.overflow = focused ? "" : "hidden"
      if (doc.body) doc.body.style.overflow = focused ? "" : "hidden"
      if (!(doc as Document & { __babaCtxBound?: boolean }).__babaCtxBound) {
        ;(doc as Document & { __babaCtxBound?: boolean }).__babaCtxBound = true
        doc.addEventListener("contextmenu", (event) => {
          event.preventDefault()
          const rect = iframe.getBoundingClientRect()

          iframe.dispatchEvent(
            new MouseEvent("contextmenu", {
              bubbles: true,
              cancelable: true,
              clientX: rect.left + event.clientX,
              clientY: rect.top + event.clientY,
            }),
          )
        })
      }
      const scrollEl = doc.scrollingElement ?? doc.documentElement
      const next = scrollEl.scrollHeight > scrollEl.clientHeight + 2 && scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight - 2

      setMoreBelow((cur) => (cur === next ? cur : next))
    } catch {
      setMoreBelow(false)
    }
  }, [focused])

  useEffect(() => {
    syncFrame()
    const host = hostRef.current

    if (!host || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(syncFrame)

    ro.observe(host)

    return () => ro.disconnect()
  }, [syncFrame, srcDoc])

  return (
    <div ref={hostRef} className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit]">
      <iframe
        ref={iframeRef}
        onLoad={syncFrame}
        className={cn(
          "min-h-0 w-full flex-1 rounded-[inherit] border-0 bg-transparent",
          !focused || dragging ? "pointer-events-none" : "pointer-events-auto",
        )}
        title={title}
        sandbox={frameSandbox}
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
      />
      {!focused && moreBelow && (
        <div
          aria-hidden
          style={{
            background: "linear-gradient(to bottom, transparent 0%, color-mix(in oklch, var(--paper-bg) 76%, transparent) 58%, var(--paper-bg) 100%)",
          }}
          className="pointer-events-none absolute inset-x-0 bottom-0 flex h-10 items-end justify-center rounded-b-[inherit] pb-1"
        >
          <ChevronDownIcon className="size-3 text-muted-foreground/55 transition-colors group-hover:text-muted-foreground/85" />
        </div>
      )}
    </div>
  )
}

type DiffLine =
  | { kind: "meta"; text: string }
  | { kind: "hunk"; text: string }
  | { kind: "add"; text: string }
  | { kind: "del"; text: string }
  | { kind: "ctx"; text: string }

const parseDiff = (body: string): { lines: DiffLine[]; adds: number; dels: number } => {
  const lines: DiffLine[] = []
  let adds = 0
  let dels = 0

  for (const raw of body.replace(/\r\n/g, "\n").split("\n")) {
    if (raw.startsWith("@@")) {
      lines.push({ kind: "hunk", text: raw })
    } else if (raw.startsWith("+++ ") || raw.startsWith("--- ") || raw.startsWith("diff --git ")) {
      lines.push({ kind: "meta", text: raw })
    } else if (raw.startsWith("+")) {
      adds++
      lines.push({ kind: "add", text: raw })
    } else if (raw.startsWith("-")) {
      dels++
      lines.push({ kind: "del", text: raw })
    } else {
      lines.push({ kind: "ctx", text: raw })
    }
  }

  return { lines, adds, dels }
}

type SplitPair =
  | { kind: "banner"; text: string; tone: "hunk" | "meta" }
  | { kind: "pair"; left?: { kind: "del" | "ctx"; text: string }; right?: { kind: "add" | "ctx"; text: string } }

const buildSplitPairs = (lines: DiffLine[]): SplitPair[] => {
  const out: SplitPair[] = []
  let i = 0

  while (i < lines.length) {
    const cur = lines[i]!

    if (cur.kind === "hunk" || cur.kind === "meta") {
      out.push({ kind: "banner", text: cur.text, tone: cur.kind })
      i++
      continue
    }
    if (cur.kind === "ctx") {
      out.push({ kind: "pair", left: { kind: "ctx", text: cur.text }, right: { kind: "ctx", text: cur.text } })
      i++
      continue
    }

    const dels: string[] = []
    const adds: string[] = []

    while (i < lines.length && lines[i]!.kind === "del") {
      dels.push(lines[i]!.text)
      i++
    }
    while (i < lines.length && lines[i]!.kind === "add") {
      adds.push(lines[i]!.text)
      i++
    }

    const len = Math.max(dels.length, adds.length)

    for (let k = 0; k < len; k++) {
      out.push({
        kind: "pair",
        ...(dels[k] !== undefined ? { left: { kind: "del" as const, text: dels[k]! } } : {}),
        ...(adds[k] !== undefined ? { right: { kind: "add" as const, text: adds[k]! } } : {}),
      })
    }
  }

  return out
}

/** Counts added and removed lines in a unified diff body for quiet gallery caption metadata. */
export function diffStats(body: string): { adds: number; dels: number } {
  const { adds, dels } = parseDiff(body)

  return { adds, dels }
}

/** Pure paper diff printout supporting unified or split view and click-to-bookmark pencil highlights. */
export function DiffExhibit({ body, mode = "unified", focused = true }: { body: string; mode?: "unified" | "split"; focused?: boolean }) {
  const { lines } = useMemo(() => parseDiff(body), [body])
  const splitRows = useMemo(() => (mode === "split" ? buildSplitPairs(lines) : []), [lines, mode])
  const [marked, setMarked] = useState<Set<number>>(() => new Set())

  const toggleMark = (idx: number) => {
    setMarked((cur) => {
      const next = new Set(cur)

      if (next.has(idx)) next.delete(idx)
      else next.add(idx)

      return next
    })
  }

  if (mode === "split") {
    return (
      <div className="min-w-full py-2 font-mono text-meta leading-[1.55]">
        {splitRows.map((row, idx) =>
          row.kind === "banner" ? (
            <div
              key={idx}
              className={cn(
                "px-3 py-0.5 text-badge whitespace-pre",
                row.tone === "hunk" ? "mt-1 text-muted-foreground/85" : "text-muted-foreground/60",
              )}
            >
              {row.text}
            </div>
          ) : (
            <div
              key={idx}
              onPointerDown={(e) => {
                if (focused && e.button === 0) e.stopPropagation()
              }}
              onClick={() => {
                if (focused) toggleMark(idx)
              }}
              className={cn("grid grid-cols-2 divide-x divide-border/50", focused && "cursor-pointer", marked.has(idx) && "studio-diff-marked")}
            >
              <div
                className={cn(
                  "min-w-0 overflow-hidden px-2.5 whitespace-pre-wrap break-words",
                  row.left?.kind === "del" ? "bg-destructive/[0.08] text-foreground/80" : "text-foreground/65",
                )}
              >
                {row.left ? (
                  row.left.kind === "del" ? (
                    <>
                      <span className="text-destructive">-</span>
                      {row.left.text.slice(1)}
                    </>
                  ) : (
                    row.left.text || "\u200b"
                  )
                ) : (
                  "\u200b"
                )}
              </div>
              <div
                className={cn(
                  "min-w-0 overflow-hidden px-2.5 whitespace-pre-wrap break-words",
                  row.right?.kind === "add" ? "bg-success/[0.08] text-foreground/95" : "text-foreground/65",
                )}
              >
                {row.right ? (
                  row.right.kind === "add" ? (
                    <>
                      <span className="text-success">+</span>
                      {row.right.text.slice(1)}
                    </>
                  ) : (
                    row.right.text || "\u200b"
                  )
                ) : (
                  "\u200b"
                )}
              </div>
            </div>
          ),
        )}
      </div>
    )
  }

  return (
    <div className="w-max min-w-full py-2.5 font-mono text-meta leading-[1.6]">
      {lines.map((line, i) => (
        <div
          key={i}
          onPointerDown={(e) => {
            if (focused && e.button === 0) e.stopPropagation()
          }}
          onClick={() => {
            if (focused) toggleMark(i)
          }}
          className={cn(
            "px-3.5 whitespace-pre transition-colors",
            focused && "cursor-pointer",
            line.kind === "hunk" && "my-1 text-badge text-muted-foreground/80",
            line.kind === "meta" && "text-badge text-muted-foreground/65",
            line.kind === "add" && "bg-success/[0.08] text-foreground/95",
            line.kind === "del" && "bg-destructive/[0.08] text-foreground/75",
            line.kind === "ctx" && "text-foreground/65",
            marked.has(i) && "studio-diff-marked",
          )}
        >
          {line.kind === "add" ? (
            <>
              <span className="text-success">+</span>
              {line.text.slice(1)}
            </>
          ) : line.kind === "del" ? (
            <>
              <span className="text-destructive">-</span>
              {line.text.slice(1)}
            </>
          ) : (
            line.text || "\u200b"
          )}
        </div>
      ))}
    </div>
  )
}

type ParsedTable = {
  headers: string[]
  aligns: ("left" | "center" | "right")[]
  rows: string[][]
}

const splitRow = (line: string): string[] => {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "")

  return trimmed.split("|").map((cell) => cell.trim())
}

const isSepRow = (cells: string[]): boolean => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))

const parseTable = (body: string): ParsedTable => {
  const rawLines = body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)

  if (rawLines.length === 0) return { headers: [], aligns: [], rows: [] }

  const first = splitRow(rawLines[0]!)
  const second = rawLines[1] ? splitRow(rawLines[1]) : []
  const hasSep = isSepRow(second)
  const aligns: ("left" | "center" | "right")[] = hasSep
    ? second.map((c) => (c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : "left"))
    : first.map(() => "left")
  const rows = rawLines.slice(hasSep ? 2 : 1).map(splitRow)

  return { headers: first, aligns, rows }
}

const looksNumeric = (value: string): boolean => /^[+-]?\d[\d.,]*(\s*(ms|s|%|px|KB|MB|B))?$/.test(value) || /^[+-]\d+\s+[+-]\d+$/.test(value)

const sortKeyOf = (value: string): number | string => {
  const num = /^([+-]?\d[\d.]*)/.exec(value.trim())

  if (num) {
    const parsed = Number.parseFloat(num[1]!)

    if (Number.isFinite(parsed)) return parsed
  }

  return value.toLowerCase()
}

/** Pure editorial ledger/table sheet with quiet click-to-sort column headers. */
export function TableExhibit({ body }: { body: string }) {
  const parsed = useMemo(() => parseTable(body), [body])
  const [sort, setSort] = useState<{ col: number; dir: "asc" | "desc" } | null>(null)

  const sortedRows = useMemo(() => {
    if (!sort) return parsed.rows
    const { col, dir } = sort
    const mult = dir === "asc" ? 1 : -1

    return [...parsed.rows].sort((a, b) => {
      const av = sortKeyOf(a[col] ?? "")
      const bv = sortKeyOf(b[col] ?? "")

      if (typeof av === "number" && typeof bv === "number") return (av - bv) * mult

      return String(av).localeCompare(String(bv)) * mult
    })
  }, [parsed.rows, sort])

  const cycleSort = (col: number) => {
    setSort((cur) => {
      if (!cur || cur.col !== col) return { col, dir: "asc" }
      if (cur.dir === "asc") return { col, dir: "desc" }

      return null
    })
  }

  return (
    <div className="p-2">
      <table className="w-full border-collapse text-start text-meta">
        {parsed.headers.length > 0 && (
          <thead className="sticky top-0 z-10 border-b border-border/70" style={{ backgroundColor: "var(--paper-bg)" }}>
            <tr>
              {parsed.headers.map((h, i) => {
                const active = sort?.col === i

                return (
                  <th
                    key={i}
                    scope="col"
                    className={cn(
                      "px-2.5 py-1.5 text-badge font-medium text-muted-foreground whitespace-nowrap",
                      parsed.aligns[i] === "right" ? "text-right" : parsed.aligns[i] === "center" ? "text-center" : "text-left",
                    )}
                  >
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        if (e.button === 0) e.stopPropagation()
                      }}
                      onClick={() => cycleSort(i)}
                      className={cn(
                        "inline-flex items-center gap-1 transition-colors outline-none hover:text-foreground",
                        active && "text-foreground",
                      )}
                    >
                      <span>{h}</span>
                      {active && <span className="font-mono text-[9px]">{sort.dir === "asc" ? "↑" : "↓"}</span>}
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
        )}
        <tbody className="divide-y divide-border/45">
          {sortedRows.map((cells, rIdx) => (
            <tr key={rIdx} className="transition-colors hover:bg-foreground/[0.025]">
              {cells.map((cell, cIdx) => (
                <td
                  key={cIdx}
                  className={cn(
                    "px-2.5 py-2 align-top text-foreground/85",
                    parsed.aligns[cIdx] === "right" ? "text-right" : parsed.aligns[cIdx] === "center" ? "text-center" : "text-left",
                    (cIdx === 0 || looksNumeric(cell)) && "font-mono text-meta tabular-nums",
                    cIdx === 0 && "text-foreground/70",
                  )}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

type ContrastSide = { label: string; text: string; isDiff: boolean }

const parseContrastBody = (body: string): [ContrastSide, ContrastSide] => {
  const parts = body.split(/\n---\n/)
  const parseHalf = (raw: string, fallbackLabel: string): ContrastSide => {
    const trimmed = raw.trim()
    const header = /^\[([^\]]+)\]\s*\n?([\s\S]*)$/.exec(trimmed)
    const label = header ? header[1]!.trim() : fallbackLabel
    const text = (header ? header[2]! : trimmed).trim()
    const isDiff = text.split("\n").some((line) => line.startsWith("+ ") || line.startsWith("- "))

    return { label, text, isDiff }
  }

  return [parseHalf(parts[0] ?? "", "Before"), parseHalf(parts[1] ?? "", "After")]
}

/** Side-by-side or in-place Flip contrast sheet so the viewer can compare minimal pairs simultaneously or overlaid. */
export function ContrastExhibit({ body, mode = "side", focused = true }: { body: string; mode?: "side" | "flip"; focused?: boolean }) {
  const [before, after] = useMemo(() => parseContrastBody(body), [body])
  const [flipped, setFlipped] = useState(false)

  if (mode === "flip") {
    const active = flipped ? after : before

    return (
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit]">
        <div
          onPointerDown={(e) => {
            if (e.button === 0) e.stopPropagation()
          }}
          className="flex shrink-0 items-center gap-1 border-b border-border/55 px-3 py-1.5"
        >
          <button
            type="button"
            onClick={() => setFlipped(false)}
            className={cn(
              "rounded-xs px-2 py-0.5 text-badge transition-colors",
              !flipped ? "bg-destructive/[0.09] font-medium text-destructive/90" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {before.label}
          </button>
          <button
            type="button"
            onClick={() => setFlipped(true)}
            className={cn(
              "rounded-xs px-2 py-0.5 text-badge transition-colors",
              flipped ? "bg-success/[0.09] font-medium text-success/95" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {after.label}
          </button>
        </div>
        <div
          className={cn(
            "flex flex-1 flex-col justify-center p-4 transition-colors",
            focused && "cursor-pointer",
            flipped ? "bg-success/[0.03]" : "bg-destructive/[0.03]",
          )}
        >
          <div
            onPointerDown={(e) => {
              if (focused && e.button === 0) e.stopPropagation()
            }}
            onClick={() => {
              if (focused) setFlipped((was) => !was)
            }}
            title={focused ? "Click to flip between states" : undefined}
          >
            {active.isDiff ? (
              <pre className="font-mono text-meta leading-relaxed whitespace-pre-wrap text-foreground/90">{active.text}</pre>
            ) : (
              <p className="text-body leading-relaxed whitespace-pre-wrap text-foreground/90">{active.text}</p>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="grid min-h-full flex-1 grid-cols-2 divide-x divide-border/60 rounded-[inherit]">
      <div className="flex flex-col bg-destructive/[0.025] p-3.5">
        <span className="mb-1.5 text-badge font-medium text-destructive/80">{before.label}</span>
        {before.isDiff ? (
          <pre className="font-mono text-meta leading-relaxed whitespace-pre-wrap text-foreground/80">{before.text}</pre>
        ) : (
          <p className="text-meta leading-relaxed whitespace-pre-wrap text-muted-foreground">{before.text}</p>
        )}
      </div>
      <div className="flex flex-col bg-success/[0.025] p-3.5">
        <span className="mb-1.5 text-badge font-medium text-success/90">{after.label}</span>
        {after.isDiff ? (
          <pre className="font-mono text-meta leading-relaxed whitespace-pre-wrap text-foreground/90">{after.text}</pre>
        ) : (
          <p className="text-meta leading-relaxed whitespace-pre-wrap text-foreground/90">{after.text}</p>
        )}
      </div>
    </div>
  )
}

type SequenceStep = {
  title: string
  detail: string
  evidence?: string
}

const parseSequence = (body: string): SequenceStep[] =>
  body
    .split(/\n---\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk, idx) => {
      const lines = chunk.split("\n")
      const header = /^\[([^\]]+)\]\s*$/.exec(lines[0]!.trim())
      const title = header ? header[1]!.trim() : `Step ${idx + 1}`
      const rest = header ? lines.slice(1) : lines
      const evidenceLines: string[] = []
      const detailLines: string[] = []

      for (const line of rest) {
        if (line.trimStart().startsWith("> ")) evidenceLines.push(line.trimStart().slice(2))
        else detailLines.push(line)
      }

      return {
        title,
        detail: detailLines.join("\n").trim(),
        ...(evidenceLines.length > 0 ? { evidence: evidenceLines.join("\n") } : {}),
      }
    })

/** Interactive architectural step-through causal trace sheet (step-by-step OR whole overview). */
export function SequenceExhibit({ body }: { body: string }) {
  const steps = useMemo(() => parseSequence(body), [body])
  const [index, setIndex] = useState(0)
  const [showAll, setShowAll] = useState(false)

  if (steps.length === 0) return null

  const safeIdx = Math.min(index, steps.length - 1)
  const current = steps[safeIdx]!

  return (
    <div className="flex min-h-full flex-1 flex-col rounded-[inherit]">
      <div
        onPointerDown={(e) => {
          if (e.button === 0) e.stopPropagation()
        }}
        style={{ backgroundColor: "var(--paper-bg)" }}
        className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-2 border-b border-border/55 px-3 py-2"
      >
        <div className="flex min-w-0 items-center gap-1">
          {steps.map((step, i) => {
            const active = !showAll && i === safeIdx

            return (
              <div key={i} className="flex items-center gap-1">
                {i > 0 && <span aria-hidden className="h-px w-3 bg-border/80" />}
                <button
                  type="button"
                  title={step.title}
                  onClick={() => {
                    setShowAll(false)
                    setIndex(i)
                  }}
                  className={cn(
                    "inline-flex size-5 items-center justify-center rounded-full font-mono text-badge tabular-nums transition-colors",
                    active
                      ? "bg-foreground text-background font-semibold"
                      : "bg-foreground/[0.06] text-muted-foreground hover:bg-foreground/[0.12] hover:text-foreground",
                  )}
                >
                  {i + 1}
                </button>
              </div>
            )
          })}
        </div>
        <div className="flex shrink-0 items-center gap-0.5 text-badge text-muted-foreground">
          {!showAll && (
            <>
              <button
                type="button"
                aria-label="Previous step"
                disabled={safeIdx === 0}
                onClick={() => setIndex((cur) => Math.max(0, cur - 1))}
                className="inline-flex size-5 items-center justify-center rounded-xs hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-30"
              >
                <ChevronLeftIcon className="size-3" />
              </button>
              <button
                type="button"
                aria-label="Next step"
                disabled={safeIdx === steps.length - 1}
                onClick={() => setIndex((cur) => Math.min(steps.length - 1, cur + 1))}
                className="inline-flex size-5 items-center justify-center rounded-xs hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-30"
              >
                <ChevronRightIcon className="size-3" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowAll((was) => !was)}
            className={cn(
              "ml-1 rounded-xs px-1.5 py-0.5 transition-colors hover:text-foreground",
              showAll && "bg-foreground/[0.07] font-medium text-foreground",
            )}
          >
            {showAll ? "Step" : "All"}
          </button>
        </div>
      </div>

      {showAll ? (
        <div className="px-3.5 py-1.5">
          <ol className="divide-y divide-border/45">
            {steps.map((step, i) => (
              <li key={i} className="flex gap-2.5 py-2">
                <span className="mt-0.5 font-mono text-badge text-muted-foreground/75 tabular-nums">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <p className="text-meta font-medium text-foreground/92">{step.title}</p>
                  {step.detail && <p className="mt-0.5 text-meta leading-relaxed text-muted-foreground">{step.detail}</p>}
                  {step.evidence && (
                    <pre className="mt-1 overflow-x-auto rounded-xs bg-foreground/[0.04] px-2 py-1 font-mono text-badge text-foreground/85">
                      {step.evidence}
                    </pre>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-between p-4">
          <div>
            <p className="text-body font-semibold text-foreground/95">
              <span className="mr-1.5 font-mono text-meta font-normal text-muted-foreground tabular-nums">0{safeIdx + 1}</span>
              {current.title}
            </p>
            {current.detail && <p className="mt-1.5 text-meta leading-relaxed text-muted-foreground">{current.detail}</p>}
          </div>
          {current.evidence && (
            <pre className="mt-3 overflow-x-auto rounded-sm border border-border/55 bg-foreground/[0.03] px-2.5 py-2 font-mono text-meta text-foreground/85">
              {current.evidence}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}

const toImageSrc = (raw: string): string => {
  const trimmed = raw.trim()

  if (trimmed.startsWith("<svg")) {
    const bytes = new TextEncoder().encode(trimmed)
    let bin = ""

    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!)

    return `data:image/svg+xml;base64,${btoa(bin)}`
  }

  return trimmed
}

/** Mounted image or standalone SVG proof print with clean paper margin. */
export function ImageExhibit({ title, body }: { title: string; body: string }) {
  const src = toImageSrc(body)

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[inherit] p-2.5">
      {src ? (
        <img src={src} alt={title} draggable={false} className="max-h-full max-w-full rounded-xs object-contain" />
      ) : (
        <span className="text-meta text-muted-foreground">No image source</span>
      )}
    </div>
  )
}

export type NoteBlock =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "code"; text: string }
  | { kind: "quote"; lines: string[] }
  | { kind: "ul"; items: { text: string; checked?: boolean }[] }
  | { kind: "ol"; items: string[] }
  | { kind: "hr" }
  | { kind: "p"; lines: string[] }

/** Parses sticky-note Markdown into compact block structures (headings, lists/tasks, quotes, fences, paragraphs). */
export function parseNoteBlocks(body: string): NoteBlock[] {
  const lines = body.replace(/\r\n/g, "\n").split("\n")
  const blocks: NoteBlock[] = []
  let i = 0

  while (i < lines.length) {
    const raw = lines[i]!
    const trimmed = raw.trim()

    if (!trimmed) {
      i++
      continue
    }
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = []

      i++
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
        codeLines.push(lines[i]!)
        i++
      }
      if (i < lines.length) i++
      blocks.push({ kind: "code", text: codeLines.join("\n") })
      continue
    }
    if (/^(?:---|\*\*\*|___)\s*$/.test(trimmed)) {
      blocks.push({ kind: "hr" })
      i++
      continue
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed)

    if (heading) {
      blocks.push({ kind: "heading", level: heading[1]!.length as 1 | 2 | 3, text: heading[2]!.trim() })
      i++
      continue
    }
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = []

      while (i < lines.length && /^>\s?/.test(lines[i]!.trim())) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ""))
        i++
      }
      blocks.push({ kind: "quote", lines: quoteLines })
      continue
    }
    if (/^[-*]\s+/.test(trimmed)) {
      const items: { text: string; checked?: boolean }[] = []

      while (i < lines.length && /^[-*]\s+/.test(lines[i]!.trim())) {
        const rest = lines[i]!.trim().replace(/^[-*]\s+/, "")
        const task = /^\[([ xX])\]\s+(.+)$/.exec(rest)

        if (task) items.push({ text: task[2]!, checked: task[1]!.toLowerCase() === "x" })
        else items.push({ text: rest })
        i++
      }
      blocks.push({ kind: "ul", items })
      continue
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []

      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^\d+\.\s+/, ""))
        i++
      }
      blocks.push({ kind: "ol", items })
      continue
    }

    const para: string[] = []

    while (i < lines.length) {
      const cur = lines[i]!.trim()

      if (
        !cur ||
        cur.startsWith("```") ||
        /^(?:---|\*\*\*|___)\s*$/.test(cur) ||
        /^#{1,3}\s+/.test(cur) ||
        /^>\s?/.test(cur) ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur)
      ) {
        break
      }
      para.push(lines[i]!)
      i++
    }
    blocks.push({ kind: "p", lines: para })
  }

  return blocks
}

const INLINE_RE = /`([^`\n]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|~~([^~\n]+)~~|\*([^*\n]+)\*/g
const SAFE_HREF = /^(?:https?:\/\/|mailto:)/i

const renderInline = (text: string, prefix: string): ReactNode[] => {
  const out: ReactNode[] = []
  let last = 0
  let part = 0

  // Use matchAll (independent cloned iterator per call) so recursive bold/italic/strike calls never clobber lastIndex.
  for (const m of text.matchAll(INLINE_RE)) {
    const idx = m.index ?? 0

    if (idx > last) out.push(text.slice(last, idx))
    const key = `${prefix}-${part++}`

    if (m[1] !== undefined) {
      out.push(
        <code key={key} className="rounded-xs bg-foreground/[0.07] px-1 py-0.5 font-mono text-[0.92em] break-words text-foreground/90">
          {m[1]}
        </code>,
      )
    } else if (m[2] !== undefined && m[3] !== undefined) {
      if (SAFE_HREF.test(m[3])) {
        out.push(
          <a
            key={key}
            href={m[3]}
            target="_blank"
            rel="noreferrer noopener"
            onPointerDown={(e) => {
              if (e.button === 0) e.stopPropagation()
            }}
            className="break-words text-foreground/85 underline decoration-foreground/35 underline-offset-2 hover:text-foreground hover:decoration-foreground"
          >
            {m[2]}
          </a>,
        )
      } else {
        out.push(m[2])
      }
    } else if (m[4] !== undefined || m[5] !== undefined) {
      out.push(
        <strong key={key} className="font-semibold text-foreground/92">
          {renderInline(m[4] ?? m[5]!, key)}
        </strong>,
      )
    } else if (m[6] !== undefined) {
      out.push(
        <del key={key} className="line-through opacity-70">
          {renderInline(m[6], key)}
        </del>,
      )
    } else if (m[7] !== undefined) {
      out.push(
        <em key={key} className="italic">
          {renderInline(m[7], key)}
        </em>,
      )
    }

    last = idx + m[0].length
  }

  if (last < text.length) out.push(text.slice(last))

  return out
}

const renderSoftLines = (lines: string[], keyPrefix: string): ReactNode[] =>
  lines.flatMap((line, idx) =>
    idx === 0 ? renderInline(line, `${keyPrefix}-l${idx}`) : [<br key={`${keyPrefix}-br${idx}`} />, ...renderInline(line, `${keyPrefix}-l${idx}`)],
  )

/** Word-wrapping Markdown view renderer for sticky notes (`kind: "note"`), safe and zero-dependency. */
export function NoteMarkdown({ body }: { body: string }) {
  const blocks = useMemo(() => parseNoteBlocks(body), [body])

  return (
    <div className="space-y-1.5 text-meta leading-relaxed break-words text-muted-foreground">
      {blocks.map((block, idx) => {
        const key = `b${idx}`

        if (block.kind === "heading") {
          return (
            <p
              key={key}
              className={cn(
                "font-semibold break-words text-foreground/92",
                block.level === 1 ? "text-body" : "text-meta",
              )}
            >
              {renderInline(block.text, key)}
            </p>
          )
        }
        if (block.kind === "code") {
          return (
            <pre
              key={key}
              className="rounded-xs bg-foreground/[0.05] px-2 py-1.5 font-mono text-badge leading-relaxed whitespace-pre-wrap break-words text-foreground/85"
            >
              {block.text}
            </pre>
          )
        }
        if (block.kind === "hr") {
          return <hr key={key} className="border-border/55" />
        }
        if (block.kind === "quote") {
          return (
            <blockquote key={key} className="border-l-2 border-foreground/20 pl-2 break-words italic">
              {renderSoftLines(block.lines, key)}
            </blockquote>
          )
        }
        if (block.kind === "ul") {
          return (
            <ul key={key} className="space-y-0.5">
              {block.items.map((item, i) => (
                <li key={i} className="flex items-start gap-1.5 break-words">
                  {item.checked !== undefined ? (
                    <span
                      aria-hidden
                      className={cn(
                        "mt-[3px] inline-flex size-3 shrink-0 items-center justify-center rounded-[2px] border font-mono text-[9px] leading-none",
                        item.checked ? "border-foreground/45 bg-foreground/12 text-foreground" : "border-foreground/30",
                      )}
                    >
                      {item.checked ? "✓" : ""}
                    </span>
                  ) : (
                    <span aria-hidden className="mt-[6px] size-1 shrink-0 rounded-full bg-foreground/40" />
                  )}
                  <span className={cn("min-w-0 flex-1 break-words", item.checked && "line-through opacity-65")}>
                    {renderInline(item.text, `${key}-u${i}`)}
                  </span>
                </li>
              ))}
            </ul>
          )
        }
        if (block.kind === "ol") {
          return (
            <ol key={key} className="space-y-0.5">
              {block.items.map((item, i) => (
                <li key={i} className="flex items-start gap-1.5 break-words">
                  <span className="shrink-0 font-mono text-badge text-muted-foreground/75 tabular-nums">{i + 1}.</span>
                  <span className="min-w-0 flex-1 break-words">{renderInline(item, `${key}-o${i}`)}</span>
                </li>
              ))}
            </ol>
          )
        }

        return (
          <p key={key} className="break-words">
            {renderSoftLines(block.lines, key)}
          </p>
        )
      })}
    </div>
  )
}
