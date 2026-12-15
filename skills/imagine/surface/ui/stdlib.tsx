// Standard library of ~26 composable React views for Imagine's declarative widget trees:
// layout (Stack, Grid, Split, Scroll, Tabs), text/diagram (Heading, Text, Markdown, Badge, Callout, Divider, Topic, Pill),
// data/evidence (Metric, KeyValue, Table, BarList, Diff, Code, Sequence, Contrast), interactive controls
// (Segmented, Toggle, Select, Button), and media/escape hatch (Image, Html).
import { useMemo, useState, type ComponentType, type ReactNode } from "react"
import { ArrowUpRightIcon } from "lucide-react"
import { Button as KitButton, cn, Content, Switch, type PresetId } from "babavoss/kit"
import { documentOf } from "../document.ts"
import { lookupState } from "../src/tree.ts"
import {
  ContrastExhibit,
  DiffExhibit,
  HtmlExhibit,
  ImageExhibit,
  SequenceExhibit,
  TableExhibit,
} from "./exhibits.tsx"

export type ViewContext = {
  widgetId: string
  chrome: "sheet" | "note" | "bare" | "frame"
  focused: boolean
  dragging: boolean
  state: Record<string, unknown>
  boardState: Record<string, unknown>
  setState: (path: string, value: unknown) => void
  setBoardState: (path: string, value: unknown) => void
  openLink: (at: string) => void
  mode: "light" | "dark"
  scale: number
  reduced: boolean
  theme: PresetId | "dynamic"
  numbers: { hue: number; tint: number; vivid: number }
}

export type StdlibProps = Record<string, unknown> & {
  children?: ReactNode
  ctx: ViewContext
}

const stopLeftPointer = (e: React.PointerEvent) => {
  if (e.button === 0) e.stopPropagation()
}

const TONE_TEXT: Record<string, string> = {
  default: "text-foreground/90",
  neutral: "text-foreground/90",
  muted: "text-muted-foreground",
  accent: "text-primary",
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
}

const TONE_DOT: Record<string, string> = {
  neutral: "bg-foreground/35",
  accent: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
}

const TONE_BAR: Record<string, string> = {
  neutral: "bg-foreground/35",
  accent: "bg-primary/75",
  success: "bg-success/75",
  warning: "bg-warning/80",
  danger: "bg-destructive/75",
}

const TONE_BORDER: Record<string, string> = {
  neutral: "border-border",
  accent: "border-primary/50",
  success: "border-success/50",
  warning: "border-warning/60",
  danger: "border-destructive/55",
}

const TONE_BADGE: Record<string, string> = {
  neutral: "bg-foreground/[0.06] text-foreground/80",
  accent: "bg-primary/12 text-primary",
  success: "bg-success/12 text-success",
  warning: "bg-warning/15 text-warning",
  danger: "bg-destructive/12 text-destructive",
}

const asStr = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : fallback)
const asNum = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback)
const asBool = (v: unknown, fallback = false): boolean => (typeof v === "boolean" ? v : fallback)

// ─── Layout Views ─────────────────────────────────────────────────────────────

function StackView({ direction, gap, padding, align, justify, fill, children }: StdlibProps) {
  const row = direction === "row"
  const alignCls =
    align === "center" ? "items-center" : align === "end" ? "items-end" : align === "start" ? "items-start" : "items-stretch"
  const justifyCls =
    justify === "center"
      ? "justify-center"
      : justify === "end"
        ? "justify-end"
        : justify === "between"
          ? "justify-between"
          : "justify-start"

  return (
    <div
      style={{ gap: asNum(gap, 10), padding: asNum(padding, 0) }}
      className={cn("flex min-h-0 min-w-0", row ? "flex-row" : "flex-col", alignCls, justifyCls, asBool(fill, true) && "flex-1")}
    >
      {children}
    </div>
  )
}

function GridView({ cols, gap, padding, children }: StdlibProps) {
  const count = Math.max(1, Math.min(6, Math.round(asNum(cols, 2))))

  return (
    <div
      style={{
        gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`,
        gap: asNum(gap, 10),
        padding: asNum(padding, 0),
      }}
      className="grid min-h-0 min-w-0"
    >
      {children}
    </div>
  )
}

function SplitView({ direction, ratio, gap, padding, divider, children }: StdlibProps) {
  const isCol = direction === "col"
  const r = Math.max(0.2, Math.min(0.8, asNum(ratio, 0.5)))
  const list = Array.isArray(children) ? children : [children]
  const first = list[0] ?? null
  const second = list[1] ?? null

  return (
    <div
      style={{
        gap: asNum(gap, 12),
        padding: asNum(padding, 0),
        gridTemplateColumns: isCol ? undefined : `${r}fr ${1 - r}fr`,
        gridTemplateRows: isCol ? `${r}fr ${1 - r}fr` : undefined,
      }}
      className={cn("grid min-h-0 min-w-0 flex-1", asBool(divider) && (isCol ? "divide-y divide-border/55" : "divide-x divide-border/55"))}
    >
      <div className="flex min-h-0 min-w-0 flex-col">{first}</div>
      <div className="flex min-h-0 min-w-0 flex-col">{second}</div>
    </div>
  )
}

function ScrollView({ padding, children }: StdlibProps) {
  const pad = asNum(padding, 14)

  // Scrolling is owned at the board's widget level (WidgetScrollSurface); ScrollView acts as a clean padded wrapper.
  return (
    <div style={{ padding: pad }} className="flex min-w-0 flex-col">
      {children}
    </div>
  )
}

function TabsView({ bind, defaultValue, tabs, padding, children, ctx }: StdlibProps) {
  const tabList = Array.isArray(tabs)
    ? tabs.filter((t): t is { value: string; label: string } => typeof t === "object" && t !== null && typeof (t as { value?: unknown }).value === "string")
    : []
  const bindPath = typeof bind === "string" && bind.trim() ? bind.trim() : undefined
  const [localTab, setLocalTab] = useState<string>(() => asStr(defaultValue, tabList[0]?.value ?? ""))
  const boundValue = bindPath ? lookupState(bindPath, ctx.state, ctx.boardState) : undefined
  const active = typeof boundValue === "string" && boundValue ? boundValue : localTab || tabList[0]?.value || ""
  const activeIdx = Math.max(
    0,
    tabList.findIndex((t) => t.value === active),
  )
  const list = Array.isArray(children) ? children : [children]
  const panel = list[activeIdx] ?? list[0] ?? null

  const select = (next: string) => {
    if (bindPath) ctx.setState(bindPath, next)
    else setLocalTab(next)
  }

  return (
    <div className="flex min-h-full min-w-0 flex-1 flex-col rounded-[inherit]">
      <div
        onPointerDown={stopLeftPointer}
        style={{ backgroundColor: "var(--paper-bg)" }}
        className="sticky top-0 z-10 flex shrink-0 items-center gap-1 border-b border-border/55 px-3 py-1.5"
      >
        {tabList.map((tab) => {
          const isCurrent = tab.value === active

          return (
            <button
              key={tab.value}
              type="button"
              onClick={() => select(tab.value)}
              className={cn(
                "rounded-xs px-2 py-0.5 text-badge transition-colors",
                isCurrent ? "bg-foreground/[0.08] font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      <div style={{ padding: asNum(padding, 12) }} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {panel}
      </div>
    </div>
  )
}

// ─── Text & Diagram Views ─────────────────────────────────────────────────────

function HeadingView({ title, subtitle, size, align }: StdlibProps) {
  const titleCls =
    size === "lg"
      ? "text-title font-semibold tracking-tight"
      : size === "sm"
        ? "text-body font-semibold"
        : "text-large font-semibold tracking-tight"

  return (
    <div className={cn("flex min-w-0 flex-col justify-center", align === "center" && "items-center text-center")}>
      <h2 className={cn("truncate text-foreground/92", titleCls)}>{asStr(title)}</h2>
      {typeof subtitle === "string" && subtitle && <p className="mt-0.5 text-meta leading-snug text-muted-foreground/85">{subtitle}</p>}
    </div>
  )
}

function TextView({ content, tone, size, mono, weight }: StdlibProps) {
  const sizeCls = size === "xs" ? "text-badge" : size === "md" ? "text-body" : "text-meta"
  const weightCls = weight === "semibold" ? "font-semibold" : weight === "medium" ? "font-medium" : "font-normal"

  return (
    <p
      className={cn(
        "leading-relaxed whitespace-pre-wrap break-words",
        sizeCls,
        weightCls,
        asBool(mono) && "font-mono",
        TONE_TEXT[asStr(tone, "muted")] ?? "text-muted-foreground",
      )}
    >
      {asStr(content)}
    </p>
  )
}

function MarkdownView({ content, padding, ctx }: StdlibProps) {
  const body = asStr(content)
  const pad = asNum(padding, 0)

  if (!body) {
    return ctx.chrome === "note" ? (
      <p style={{ padding: pad }} className="text-meta text-muted-foreground/50 italic">
        Double-click to write…
      </p>
    ) : null
  }

  return (
    // A link in a note opens, and the press that follows it does not pick the note up.
    <div
      style={pad ? { padding: pad } : undefined}
      className="min-w-0"
      onPointerDown={(e) => {
        if (e.button === 0 && (e.target as Element).closest("a")) e.stopPropagation()
      }}
    >
      <Content.Markdown text={body} density="note" />
    </div>
  )
}

function BadgeView({ label, tone }: StdlibProps) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-sm px-2 py-0.5 font-mono text-badge font-medium",
        TONE_BADGE[asStr(tone, "neutral")] ?? TONE_BADGE.neutral,
      )}
    >
      {asStr(label)}
    </span>
  )
}

function CalloutView({ title, body, tone, children }: StdlibProps) {
  const t = asStr(tone, "neutral")

  return (
    <div className={cn("rounded-sm border-l-2 bg-foreground/[0.03] px-3 py-2", TONE_BORDER[t] ?? TONE_BORDER.neutral)}>
      {typeof title === "string" && title && <p className={cn("text-meta font-semibold", TONE_TEXT[t] ?? "text-foreground/90")}>{title}</p>}
      {typeof body === "string" && body && <p className="mt-0.5 text-meta leading-relaxed whitespace-pre-wrap text-muted-foreground">{body}</p>}
      {children}
    </div>
  )
}

function DividerView({ label }: StdlibProps) {
  if (typeof label === "string" && label) {
    return (
      <div className="flex items-center gap-2 py-0.5">
        <span className="h-px flex-1 bg-border/60" />
        <span className="font-mono text-badge text-muted-foreground/70">{label}</span>
        <span className="h-px flex-1 bg-border/60" />
      </div>
    )
  }

  return <hr className="border-border/60" />
}

function TopicView({ title, subtitle, tag }: StdlibProps) {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center px-4 py-2 text-center">
      {typeof tag === "string" && tag && <span className="mb-0.5 text-badge text-muted-foreground/75">{tag}</span>}
      <h2 className="max-w-full truncate text-large font-semibold text-foreground/95">{asStr(title)}</h2>
      {typeof subtitle === "string" && subtitle && <p className="mt-0.5 line-clamp-2 text-meta text-muted-foreground">{subtitle}</p>}
    </div>
  )
}

function PillView({ label, tag, tone }: StdlibProps) {
  return (
    <div className="flex h-full min-h-0 flex-1 items-center gap-2 px-3.5">
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[asStr(tone, "neutral")] ?? TONE_DOT.neutral)} />
      <span className="min-w-0 flex-1 truncate text-body font-medium text-foreground/90">{asStr(label)}</span>
      {typeof tag === "string" && tag && <span className="shrink-0 text-badge text-muted-foreground/75">{tag}</span>}
    </div>
  )
}

// ─── Data & Evidence Views ────────────────────────────────────────────────────

function MetricView({ label, value, delta, hint, tone }: StdlibProps) {
  const t = asStr(tone, "neutral")

  return (
    <div className="flex min-w-0 flex-col rounded-sm border border-border/55 bg-foreground/[0.02] px-3 py-2">
      <span className="truncate text-badge text-muted-foreground">{asStr(label)}</span>
      <div className="mt-0.5 flex items-baseline gap-2">
        <span className={cn("font-mono text-large font-semibold tabular-nums", TONE_TEXT[t] ?? "text-foreground")}>{asStr(value)}</span>
        {typeof delta === "string" && delta && <span className="font-mono text-badge text-muted-foreground tabular-nums">{delta}</span>}
      </div>
      {typeof hint === "string" && hint && <span className="mt-0.5 truncate text-badge text-muted-foreground/75">{hint}</span>}
    </div>
  )
}

function KeyValueView({ items }: StdlibProps) {
  const list = Array.isArray(items)
    ? items.filter((it): it is { key: string; value: unknown; mono?: boolean; tone?: string } => typeof it === "object" && it !== null && "key" in it)
    : []

  return (
    <dl className="divide-y divide-border/45 text-meta">
      {list.map((item, i) => (
        <div key={i} className="flex items-baseline justify-between gap-3 py-1.5 first:pt-0 last:pb-0">
          <dt className="shrink-0 text-muted-foreground">{asStr(item.key)}</dt>
          <dd
            className={cn("min-w-0 truncate text-right", item.mono && "font-mono tabular-nums", TONE_TEXT[asStr(item.tone, "default")] ?? "text-foreground/90")}
          >
            {asStr(item.value)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

type TableCol = { key: string; label: string; align?: "left" | "right" | "center"; mono?: boolean }

function StructuredTable({
  columns,
  rows,
  bindRow,
  rowKey,
  ctx,
}: {
  columns: TableCol[]
  rows: Record<string, unknown>[]
  bindRow?: string
  rowKey?: string
  ctx: ViewContext
}) {
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null)
  const keyField = rowKey || columns[0]?.key || ""
  const selectedVal = bindRow ? lookupState(bindRow, ctx.state, ctx.boardState) : undefined

  const sorted = useMemo(() => {
    if (!sort) return rows
    const mult = sort.dir === "asc" ? 1 : -1

    return [...rows].sort((a, b) => {
      const av = a[sort.key]
      const bv = b[sort.key]

      if (typeof av === "number" && typeof bv === "number") return (av - bv) * mult

      return asStr(av).localeCompare(asStr(bv), undefined, { numeric: true }) * mult
    })
  }, [rows, sort])

  const cycleSort = (key: string) => {
    setSort((cur) => {
      if (!cur || cur.key !== key) return { key, dir: "asc" }
      if (cur.dir === "asc") return { key, dir: "desc" }

      return null
    })
  }

  return (
    <div className="p-2">
      <table className="w-full border-collapse text-start text-meta">
        <thead className="sticky top-0 z-10 border-b border-border/70" style={{ backgroundColor: "var(--paper-bg)" }}>
          <tr>
            {columns.map((col) => {
              const active = sort?.key === col.key

              return (
                <th
                  key={col.key}
                  scope="col"
                  className={cn(
                    "px-2.5 py-1.5 text-badge font-medium whitespace-nowrap text-muted-foreground",
                    col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left",
                  )}
                >
                  <button
                    type="button"
                    onPointerDown={stopLeftPointer}
                    onClick={() => cycleSort(col.key)}
                    className={cn("inline-flex items-center gap-1 transition-colors outline-none hover:text-foreground", active && "text-foreground")}
                  >
                    <span>{col.label}</span>
                    {active && <span className="font-mono text-badge">{sort.dir === "asc" ? "↑" : "↓"}</span>}
                  </button>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/45">
          {sorted.map((row, rIdx) => {
            const val = keyField ? row[keyField] : undefined
            const isActiveRow = Boolean(bindRow && val !== undefined && selectedVal === val)

            return (
              <tr
                key={rIdx}
                onPointerDown={bindRow ? stopLeftPointer : undefined}
                onClick={bindRow && val !== undefined ? () => ctx.setState(bindRow, val) : undefined}
                className={cn(
                  "transition-colors",
                  bindRow && "cursor-pointer",
                  isActiveRow ? "bg-foreground/[0.07]" : "hover:bg-foreground/[0.025]",
                )}
              >
                {columns.map((col, cIdx) => (
                  <td
                    key={col.key}
                    className={cn(
                      "px-2.5 py-2 align-top text-foreground/85",
                      col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left",
                      (col.mono || cIdx === 0 || typeof row[col.key] === "number") && "font-mono text-meta tabular-nums",
                      cIdx === 0 && "text-foreground/75",
                    )}
                  >
                    {asStr(row[col.key])}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function TableView({ columns, rows, markdown, bindRow, rowKey, ctx }: StdlibProps) {
  if (Array.isArray(columns) && Array.isArray(rows)) {
    const cleanCols: TableCol[] = columns
      .filter((c): c is Record<string, unknown> => typeof c === "object" && c !== null && typeof (c as { key?: unknown }).key === "string")
      .map((c) => ({
        key: String(c.key),
        label: typeof c.label === "string" ? c.label : String(c.key),
        ...(c.align === "right" || c.align === "center" || c.align === "left" ? { align: c.align } : {}),
        ...(c.mono === true ? { mono: true } : {}),
      }))
    const cleanRows = rows.filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null && !Array.isArray(r))

    if (cleanCols.length > 0) {
      return (
        <StructuredTable
          columns={cleanCols}
          rows={cleanRows}
          bindRow={typeof bindRow === "string" && bindRow.trim() ? bindRow.trim() : undefined}
          rowKey={typeof rowKey === "string" && rowKey.trim() ? rowKey.trim() : undefined}
          ctx={ctx}
        />
      )
    }
  }

  return <TableExhibit body={asStr(markdown)} />
}

function BarListView({ items, padding }: StdlibProps) {
  const list = Array.isArray(items)
    ? items.filter(
        (it): it is { label: string; value: number; max?: number; meta?: string; tone?: string; muted?: boolean } => typeof it === "object" && it !== null,
      )
    : []
  const maxVal = Math.max(1, ...list.map((it) => Math.max(asNum(it.max, 0), asNum(it.value, 0))))

  return (
    <div style={{ padding: asNum(padding, 14) }} className="flex flex-col gap-2.5 font-mono text-badge">
      {list.map((item, i) => {
        const val = Math.max(0, asNum(item.value, 0))
        const pct = Math.max(2, Math.min(100, (val / maxVal) * 100))

        return (
          <div key={i} className="grid grid-cols-[minmax(80px,136px)_1fr_auto] items-center gap-2.5">
            <span className={cn("truncate", item.muted ? "text-muted-foreground" : "text-foreground/90")}>{asStr(item.label)}</span>
            <div className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]">
              <div style={{ width: `${pct}%` }} className={cn("h-full rounded-full", TONE_BAR[asStr(item.tone, "neutral")] ?? TONE_BAR.neutral)} />
            </div>
            <span className="text-right text-muted-foreground tabular-nums">{asStr(item.meta, String(val))}</span>
          </div>
        )
      })}
    </div>
  )
}

function DiffView({ diff, mode, bindMode, ctx }: StdlibProps) {
  const bindPath = typeof bindMode === "string" && bindMode.trim() ? bindMode.trim() : undefined
  const bound = bindPath ? lookupState(bindPath, ctx.state, ctx.boardState) : undefined
  const resolvedMode = bound === "split" || mode === "split" ? "split" : "unified"

  return <DiffExhibit body={asStr(diff)} mode={resolvedMode} focused={ctx.focused} />
}

function CodeView({ code }: StdlibProps) {
  return (
    <pre className="w-max min-w-full p-3.5 font-mono text-meta leading-relaxed text-foreground/85">{asStr(code)}</pre>
  )
}

function SequenceView({ steps, body }: StdlibProps) {
  const formatted = useMemo(() => {
    if (Array.isArray(steps) && steps.length > 0) {
      return steps
        .filter((s): s is Record<string, unknown> => typeof s === "object" && s !== null)
        .map((s, idx) => {
          const title = typeof s.title === "string" ? s.title : `Step ${idx + 1}`
          const detail = typeof s.detail === "string" ? s.detail : ""
          const evidence = typeof s.evidence === "string" ? s.evidence : ""

          return [`[${title}]`, detail, evidence ? `> ${evidence}` : ""].filter(Boolean).join("\n")
        })
        .join("\n---\n")
    }

    return asStr(body)
  }, [steps, body])

  return <SequenceExhibit body={formatted} />
}

function ContrastView({ before, after, body, mode, ctx }: StdlibProps) {
  const formatted = useMemo(() => {
    if (typeof before === "object" && before !== null && typeof after === "object" && after !== null) {
      const b = before as { label?: unknown; text?: unknown }
      const a = after as { label?: unknown; text?: unknown }

      return `[${asStr(b.label, "Before")}]\n${asStr(b.text)}\n---\n[${asStr(a.label, "After")}]\n${asStr(a.text)}`
    }

    return asStr(body)
  }, [before, after, body])

  return <ContrastExhibit body={formatted} mode={mode === "flip" ? "flip" : "side"} focused={ctx.focused} />
}

// ─── Interactive Control Views ────────────────────────────────────────────────

function SegmentedView({ bind, options, ctx }: StdlibProps) {
  const bindPath = typeof bind === "string" && bind.trim() ? bind.trim() : ""
  const opts = Array.isArray(options)
    ? options.filter((o): o is { value: string; label: string } => typeof o === "object" && o !== null && typeof (o as { value?: unknown }).value === "string")
    : []
  const current = bindPath ? asStr(lookupState(bindPath, ctx.state, ctx.boardState), opts[0]?.value ?? "") : opts[0]?.value ?? ""

  return (
    <div onPointerDown={stopLeftPointer} className="inline-flex w-fit items-center gap-0.5 rounded-md bg-foreground/[0.06] p-0.5">
      {opts.map((opt) => {
        const active = opt.value === current

        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => {
              if (bindPath) ctx.setState(bindPath, opt.value)
            }}
            className={cn(
              "rounded-xs px-2.5 py-1 text-badge transition-colors",
              active ? "bg-card font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

function ToggleView({ bind, label, ctx }: StdlibProps) {
  const bindPath = typeof bind === "string" && bind.trim() ? bind.trim() : ""
  const checked = bindPath ? Boolean(lookupState(bindPath, ctx.state, ctx.boardState)) : false

  return (
    <label onPointerDown={stopLeftPointer} className="inline-flex w-fit cursor-pointer items-center gap-2 text-meta text-foreground/90">
      <Switch checked={checked} onCheckedChange={(next) => bindPath && ctx.setState(bindPath, next)} />
      <span>{asStr(label)}</span>
    </label>
  )
}

function SelectView({ bind, label, options, ctx }: StdlibProps) {
  const bindPath = typeof bind === "string" && bind.trim() ? bind.trim() : ""
  const opts = Array.isArray(options)
    ? options.filter((o): o is { value: string; label: string } => typeof o === "object" && o !== null && typeof (o as { value?: unknown }).value === "string")
    : []
  const current = bindPath ? asStr(lookupState(bindPath, ctx.state, ctx.boardState), opts[0]?.value ?? "") : opts[0]?.value ?? ""

  return (
    <label onPointerDown={stopLeftPointer} className="flex items-center gap-2 text-meta">
      {typeof label === "string" && label && <span className="text-muted-foreground">{label}</span>}
      <select
        value={current}
        onChange={(e) => bindPath && ctx.setState(bindPath, e.target.value)}
        className="h-7 rounded-sm border border-border bg-background px-2 text-meta text-foreground outline-none focus:ring-1 focus:ring-ring"
      >
        {opts.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function ButtonView({ label, variant, set, value, link, ctx }: StdlibProps) {
  const v = variant === "default" || variant === "outline" || variant === "ghost" ? variant : "secondary"

  return (
    <KitButton
      variant={v}
      size="sm"
      onPointerDown={stopLeftPointer}
      onClick={() => {
        if (typeof set === "string" && set.trim()) ctx.setState(set.trim(), value)
        if (typeof link === "string" && link.trim()) ctx.openLink(link.trim())
      }}
      className="w-fit"
    >
      <span>{asStr(label, "Action")}</span>
      {typeof link === "string" && link.trim() && <ArrowUpRightIcon className="size-3" />}
    </KitButton>
  )
}

// ─── Media & Escape Hatch Views ───────────────────────────────────────────────

function ImageView({ src, alt }: StdlibProps) {
  return <ImageExhibit title={asStr(alt, "Image")} body={asStr(src)} />
}

function HtmlView({ html, ctx }: StdlibProps) {
  const srcDoc = useMemo(
    () =>
      documentOf(asStr(html), {
        mode: ctx.mode,
        scale: Math.round(ctx.scale * 100),
        reduced: ctx.reduced,
        theme: ctx.theme === "dynamic" ? ctx.numbers : ctx.theme,
      }),
    [html, ctx.mode, ctx.scale, ctx.reduced, ctx.theme, ctx.numbers],
  )

  return <HtmlExhibit title={ctx.widgetId} srcDoc={srcDoc} focused={ctx.focused} dragging={ctx.dragging} />
}

/** Built-in React component registry mapping declarative ViewNode `type` names to React components. */
export const STDLIB_COMPONENTS: Record<string, ComponentType<StdlibProps>> = {
  Stack: StackView,
  Grid: GridView,
  Split: SplitView,
  Scroll: ScrollView,
  Tabs: TabsView,
  Heading: HeadingView,
  Text: TextView,
  Markdown: MarkdownView,
  Badge: BadgeView,
  Callout: CalloutView,
  Divider: DividerView,
  Topic: TopicView,
  Pill: PillView,
  Metric: MetricView,
  KeyValue: KeyValueView,
  Table: TableView,
  BarList: BarListView,
  Diff: DiffView,
  Code: CodeView,
  Sequence: SequenceView,
  Contrast: ContrastView,
  Segmented: SegmentedView,
  Toggle: ToggleView,
  Select: SelectView,
  Button: ButtonView,
  Image: ImageView,
  Html: HtmlView,
}
