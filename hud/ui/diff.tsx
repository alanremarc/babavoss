// What changed in a file, line by line, wrapped to the width it has.
import { useMemo } from "react"
import { diffLines } from "../core/diff.ts"
import type { DiffLine } from "../core/diff.ts"
import { cn } from "./cn.ts"
import { Colored, useColors } from "./colored.tsx"

const looks: Record<DiffLine["kind"], string> = {
  added: "bg-success/12",
  removed: "bg-destructive/12",
  same: "",
  hunk: "bg-accent py-0.5 text-muted-foreground",
}
const signs: Record<DiffLine["kind"], string> = { added: "+", removed: "−", same: " ", hunk: "" }

/** Shows the unified diff of one file, as Git and GitHub write it. With `path` the code has its colors. */
export function Diff({ children, path, className }: { children: string; path?: string; className?: string }) {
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
  return (
    <div
      role="region"
      aria-label="Diff"
      className={cn("overflow-hidden rounded-2xl bg-muted py-1.5 font-mono text-sm/relaxed select-text", className)}
    >
      {lines.map(({ kind, line, text }, i) => (
        <div
          key={i}
          className={cn(
            "grid grid-cols-[4.5ch_2ch_minmax(0,1fr)] pr-3 [contain-intrinsic-height:1.25rem] [content-visibility:auto]",
            looks[kind]
          )}
        >
          <span aria-hidden className="pr-1 text-right text-subtle-foreground select-none">
            {line ?? "…"}
          </span>
          <span className="text-center text-muted-foreground select-none">{signs[kind]}</span>
          <span className="[overflow-wrap:anywhere] whitespace-pre-wrap">
            {kind === "hunk" ? text || " " : <Colored parts={(kind === "removed" ? before : now)[i]} />}
          </span>
        </div>
      ))}
    </div>
  )
}
