// The text of a file with its line numbers, to read and to point at.
import { useLayoutEffect, useRef } from "react"
import { cn } from "./cn.ts"
import { Colored, useColors } from "./colored.tsx"

/** Shows a file in color. It fills the place it gets and scrolls in it. */
export function Source({
  path,
  children,
  start = 1,
  mark,
  onLine,
  wrap = false,
  className,
}: {
  /** Names the file and gives its language. */
  path: string
  children: string
  /** The number of the first line, when only a part of the file is here. */
  start?: number
  /** Lines to point at, from the first to the last. They come into view. */
  mark?: readonly [number, number]
  /** Makes the numbers clickable. */
  onLine?: (line: number, e: { shiftKey: boolean }) => void
  wrap?: boolean
  className?: string
}) {
  const lines = useColors(children.replace(/\n$/, ""), path)
  const pane = useRef<HTMLDivElement>(null)
  const from = mark?.[0]
  useLayoutEffect(() => {
    if (from === undefined) return
    pane.current!.querySelector(`[data-line="${from}"]`)?.scrollIntoView({ block: "center" })
  }, [from, path])
  const digits = String(start + lines.length).length
  return (
    <div
      ref={pane}
      role="region"
      aria-label={path}
      tabIndex={0}
      className={cn("pane flex-1 py-1.5 font-mono text-sm/5 outline-offset-[-2px] select-text", className)}
    >
      <div className={cn("min-w-full", !wrap && "w-max")}>
        {lines.map((parts, i) => {
          const line = start + i
          return (
            <div
              key={i}
              data-line={line}
              className={cn(
                "flex pr-4 [contain-intrinsic-height:1.25rem] [content-visibility:auto]",
                mark && line >= mark[0] && line <= mark[1] && "bg-warning/12"
              )}
            >
              {onLine ? (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={"Line " + line}
                  onClick={(e) => onLine(line, e)}
                  className="shrink-0 pr-4 pl-3 text-right text-subtle-foreground select-none hover:text-foreground"
                  style={{ width: `calc(${digits}ch + 1.75rem)` }}
                >
                  {line}
                </button>
              ) : (
                <span
                  aria-hidden
                  className="shrink-0 pr-4 pl-3 text-right text-subtle-foreground select-none"
                  style={{ width: `calc(${digits}ch + 1.75rem)` }}
                >
                  {line}
                </span>
              )}
              <span
                className={cn(
                  "min-w-0 flex-1",
                  wrap ? "[overflow-wrap:anywhere] whitespace-pre-wrap" : "whitespace-pre"
                )}
              >
                {parts.length ? <Colored parts={parts} /> : " "}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
