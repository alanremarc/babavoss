// What changed in a file, line by line, wrapped to the width it has.
import { Fragment, useMemo, useState } from "react"
import { UnfoldVertical } from "lucide-react"
import { diffLines } from "../core/diff.ts"
import type { DiffLine } from "../core/diff.ts"
import type { Part } from "../core/colors.ts"
import { cn } from "./cn.ts"
import { Colored, useColors } from "./colored.tsx"

const looks: Record<DiffLine["kind"], string> = {
  added: "bg-success/12",
  removed: "bg-destructive/12",
  same: "",
  hunk: "",
}
const signs: Record<DiffLine["kind"], string> = { added: "+", removed: "−", same: " ", hunk: "" }

/** Shows the unified diff of one file, as Git and GitHub write it. With `path` the code has its colors. */
export function Diff({
  children,
  path,
  text,
  className,
}: {
  children: string
  path?: string
  /** The whole file as it is now. With it the lines between the changes open on a click. */
  text?: string
  className?: string
}) {
  const lines = useMemo(() => diffLines(children), [children])
  // Each side is a text of its own, so that a comment which opens in one does not color the other.
  const side = (left: DiffLine["kind"]) =>
    lines.map((l) => (l.kind === left || l.kind === "hunk" ? "" : l.text)).join("\n")
  const now = useColors(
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
      role="region"
      aria-label="Diff"
      className={cn(
        "@container overflow-hidden rounded-2xl bg-muted font-mono text-sm/5 select-text",
        // Without a gap at the edge the first line would touch the round corner.
        !lines[0]?.gap && "pt-1.5",
        !rest && "pb-1.5",
        className
      )}
    >
      {lines.map((line, i) => (
        <Fragment key={i}>
          {line.kind !== "hunk" ? (
            <Line {...line} parts={(line.kind === "removed" ? before : now)[i]} />
          ) : (
            line.gap && skipped(line.gap, i, shift(lines.slice(i).find((l) => l.kind === "same")), line.text)
          )}
        </Fragment>
      ))}
      {rest && skipped(rest, -1, shift(lines.findLast((l) => l.kind === "same")))}
    </div>
  )
}

function Line({ kind, before, after, changed, parts }: Omit<DiffLine, "text"> & { parts?: readonly Part[] }) {
  const number = "text-right text-subtle-foreground select-none"
  return (
    <div
      data-line={after ?? before}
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
        {changed && changed[1] > changed[0] ? (
          <>
            <Colored parts={cut(parts, 0, changed[0])} />
            <span className={cn("rounded-sm", kind === "added" ? "bg-success/25" : "bg-destructive/25")}>
              <Colored parts={cut(parts, ...changed)} />
            </span>
            <Colored parts={cut(parts, changed[1], Infinity)} />
          </>
        ) : (
          <Colored parts={parts?.length ? parts : [{ text: " " }]} />
        )}
      </span>
    </div>
  )
}

/** The parts of a line between two of its characters. */
function cut(parts: readonly Part[] = [], from: number, to: number): Part[] {
  let at = 0
  return parts.flatMap((part) => {
    const text = part.text.slice(Math.max(from - at, 0), Math.max(to - at, 0))
    at += part.text.length
    return text ? [{ ...part, text }] : []
  })
}
