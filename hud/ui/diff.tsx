// What changed in a file, line by line, wrapped to the width it has.
import { Fragment, memo, useImperativeHandle, useMemo, useRef, useState } from "react"
import type { Ref } from "react"
import { UnfoldVertical } from "lucide-react"
import { diffLines } from "../core/diff.ts"
import type { DiffLine } from "../core/diff.ts"
import { cutParts } from "../core/colors.ts"
import type { Part } from "../core/colors.ts"
import { useBias } from "./bias.ts"
import { cn } from "./cn.ts"
import { Colored, useColors } from "./colored.tsx"

const looks: Record<DiffLine["kind"], string> = {
  added: "bg-success/12",
  removed: "bg-destructive/12",
  same: "",
  hunk: "",
}
const signs: Record<DiffLine["kind"], string> = { added: "+", removed: "−", same: " ", hunk: "" }

export interface DiffHandle {
  /** Goes to the next change. Returns false after the last one, so that the view can go on to the next file. */
  next: () => boolean
  previous: () => boolean
}

/**
 * Shows the unified diff of one file, as Git and GitHub write it. With `path` the code has its colors. In a `Stage` it
 * fills the place and scrolls in it.
 */
export function Diff({
  children,
  path,
  text,
  className,
  ref,
}: {
  children: string
  path?: string
  /** The whole file as it is now. With it the lines between the changes open on a click. */
  text?: string
  className?: string
  /** Steps from change to change, such as from keys or a toolbar. */
  ref?: Ref<DiffHandle>
}) {
  const root = useRef<HTMLDivElement>(null)
  const staged = useBias().layout === "Stage"
  const lines = useMemo(() => diffLines(children), [children])
  // Each side is a text of its own, so that a comment which opens in one does not color the other.
  const side = (left: DiffLine["kind"]) =>
    lines.map((l) => (l.kind === left || l.kind === "hunk" ? "" : l.text)).join("\n")
  const current = useColors(
    useMemo(() => side("removed"), [lines]),
    path
  )
  const before = useColors(
    useMemo(() => side("added"), [lines]),
    path
  )
  const whole = useColors(text?.replace(/\n$/, "") ?? "", text === undefined ? undefined : path)
  const [opened, setOpened] = useState<{ of: string; gaps: readonly number[] }>({ of: children, gaps: [] })
  const gaps = opened.of === children ? opened.gaps : []
  const last = lines.findLast((l) => l.after !== undefined)?.after ?? 0
  const rest =
    text !== undefined && lines.length > 0 && whole.length > last ? ([last + 1, whole.length] as const) : undefined
  // Both sides move by the same amount until the next change.
  const shift = (line?: DiffLine) => (line?.before ?? 0) - (line?.after ?? 0)

  // Lines that changed without one between them are one change.
  const changes = useMemo(() => {
    let count = -1
    return lines.map(({ kind }, i) => {
      if (kind !== "added" && kind !== "removed") return undefined
      const before = lines[i - 1]?.kind
      if (before !== "added" && before !== "removed") count++
      return count
    })
  }, [lines])
  const [chosen, choose] = useState<{ of: string; change: number }>()
  const now = chosen?.of === children ? chosen.change : undefined
  function step(by: 1 | -1): boolean {
    const pane = root.current!.closest(".pane") ?? root.current!
    const place = pane.getBoundingClientRect()
    const firsts = [...root.current!.querySelectorAll<HTMLElement>("[data-change]")]
    const tops = firsts.map((line) => line.getBoundingClientRect().top - place.top)
    const seen = (at: number) => tops[at]! >= 0 && tops[at]! < place.height
    // It goes on from the last one, unless the person scrolled away from it.
    const next =
      now !== undefined && firsts[now] && seen(now)
        ? now + by
        : by > 0
          ? tops.findIndex((top) => top >= 0)
          : tops.findLastIndex((top) => top < place.height)
    if (!firsts[next]) return false
    choose({ of: children, change: next })
    if (!seen(next) || tops[next]! > place.height * 0.75) pane.scrollTop += tops[next]! - place.height / 4
    return true
  }
  useImperativeHandle(ref, () => ({ next: () => step(1), previous: () => step(-1) }))

  function skipped(gap: readonly [number, number], key: number, by: number, said = "") {
    if (gaps.includes(key))
      return whole
        .slice(gap[0] - 1, gap[1])
        .map((parts, i) => <Line key={i} kind="same" before={gap[0] + i + by} after={gap[0] + i} parts={parts} />)
    const count = gap[1] - gap[0] + 1
    const words = `${count.toLocaleString()} ${count === 1 ? "line" : "lines"}`
    const look = "flex w-full items-center gap-2 bg-accent px-3 py-0.5 text-left text-xs/5 text-muted-foreground"
    const content = (
      <>
        <span className="shrink-0 font-sans">{words}</span>
        <span className="truncate">{said}</span>
      </>
    )
    return text === undefined ? (
      <div className={look}>{content}</div>
    ) : (
      <button
        type="button"
        aria-label={`Show ${words}`}
        className={cn(look, "outline-offset-[-2px] hover:text-foreground")}
        onClick={() => setOpened({ of: children, gaps: [...gaps, key] })}
      >
        <UnfoldVertical aria-hidden className="size-3 shrink-0" />
        {content}
      </button>
    )
  }
  return (
    <div
      ref={root}
      role="region"
      aria-label="Diff"
      tabIndex={staged ? 0 : undefined}
      className={cn(
        "@container font-mono text-sm/5 select-text",
        staged ? "pane flex-1 outline-offset-[-2px]" : "overflow-hidden rounded-2xl bg-muted",
        // Without a gap at the edge the first line would touch the round corner.
        !lines[0]?.gap && "pt-1.5",
        !rest && "pb-1.5",
        className
      )}
    >
      {lines.map((line, i) => (
        <Fragment key={i}>
          {line.kind !== "hunk" ? (
            <Line
              kind={line.kind}
              before={line.before}
              after={line.after}
              from={line.changed?.[0]}
              to={line.changed?.[1]}
              parts={(line.kind === "removed" ? before : current)[i]}
              first={changes[i] !== undefined && changes[i] !== changes[i - 1]}
              now={now !== undefined && changes[i] === now}
            />
          ) : (
            line.gap && skipped(line.gap, i, shift(lines.slice(i).find((l) => l.kind === "same")), line.text)
          )}
        </Fragment>
      ))}
      {rest && skipped(rest, -1, shift(lines.findLast((l) => l.kind === "same")))}
    </div>
  )
}

const Line = memo(function Line({
  kind,
  before,
  after,
  from = 0,
  to = 0,
  parts,
  first,
  now,
}: Omit<DiffLine, "text" | "changed"> & {
  /** The characters that changed. */
  from?: number
  to?: number
  parts?: readonly Part[]
  /** Whether a change starts here. */
  first?: boolean
  /** Whether it belongs to the change that a step led to. */
  now?: boolean
}) {
  const number = cn("text-right select-none", now ? "font-semibold text-foreground" : "text-subtle-foreground")
  return (
    <div
      data-line={after ?? before}
      data-change={first || undefined}
      data-now={now || undefined}
      className={cn(
        "grid grid-cols-[4.5ch_2.5ch_minmax(0,1fr)] pr-3 [contain-intrinsic-height:1.25rem] [content-visibility:auto] @xl:grid-cols-[5ch_5ch_2.5ch_minmax(0,1fr)]",
        looks[kind]
      )}
    >
      <span aria-hidden className={cn(number, "hidden @xl:block")}>
        {before}
      </span>
      <span aria-hidden className={number}>
        <span className="@xl:hidden">{after ?? before}</span>
        <span className="hidden @xl:inline">{after}</span>
      </span>
      <span className="text-center text-muted-foreground select-none">{signs[kind]}</span>
      <span className="[overflow-wrap:anywhere] whitespace-pre-wrap">
        {to > from ? (
          <>
            <Colored parts={cutParts(parts, 0, from)} />
            <span className={cn("rounded-sm", kind === "added" ? "bg-success/25" : "bg-destructive/25")}>
              <Colored parts={cutParts(parts, from, to)} />
            </span>
            <Colored parts={cutParts(parts, to, Infinity)} />
          </>
        ) : (
          <Colored parts={parts?.length ? parts : [{ text: " " }]} />
        )}
      </span>
    </div>
  )
})
