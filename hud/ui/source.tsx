// The text of a file with its line numbers, to read, to point at and to find words in.
import { memo, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { Ref } from "react"
import { cutParts } from "../core/colors.ts"
import type { Part } from "../core/colors.ts"
import { findIn } from "../core/find.ts"
import type { Hit } from "../core/find.ts"
import { cn } from "./cn.ts"
import { Colored, useColors } from "./colored.tsx"
import { FindBar } from "./find-bar.tsx"
import { useKeys } from "./keys.ts"
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx"

export interface SourceNote {
  /** From the first line to the last. */
  lines: readonly [number, number]
  /** What there is to say about them. */
  text: string
}
export interface SourceHandle {
  /** Opens the find bar, such as from a button in the toolbar. */
  find: () => void
}

/** Shows a file in color. It fills the place it gets and scrolls in it. */
export function Source({
  path,
  children,
  start = 1,
  mark,
  onLine,
  notes,
  find = false,
  wrap = false,
  className,
  ref,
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
  /** Lines that something is known about. A bar beside their numbers says it on hover and on a click. */
  notes?: readonly SourceNote[]
  /** Answers Ctrl+F with a bar that finds words in the file. Give it to one file of a view. */
  find?: boolean
  wrap?: boolean
  className?: string
  ref?: Ref<SourceHandle>
}) {
  const text = children.replace(/\n$/, "")
  const lines = useColors(text, path)
  const pane = useRef<HTMLDivElement>(null)
  const [finding, setFinding] = useState(false)
  const [words, setWords] = useState("")
  const [exact, setExact] = useState(false)
  const [at, setAt] = useState(0)
  const hits = useMemo(() => (finding ? findIn(text.split("\n"), words, exact) : []), [text, finding, words, exact])
  const byLine = useMemo(() => Map.groupBy(hits, (hit) => hit.line), [hits])
  const now = hits[Math.min(at, hits.length - 1)]
  const noted = useMemo(() => {
    const all = new Map<number, string>()
    for (const { lines, text } of notes ?? [])
      for (let line = lines[0]; line <= lines[1]; line++)
        all.set(line, all.has(line) ? all.get(line) + "\n\n" + text : text)
    return all
  }, [notes])

  function open() {
    setFinding(true)
    pane.current!.parentElement!.querySelector<HTMLInputElement>("[role=search] input")?.select()
  }
  useKeys({ "mod+f": find && open })
  useImperativeHandle(ref, () => ({ find: open }), [])

  const from = mark?.[0]
  const line = (number: number) => pane.current!.querySelector(`[data-line="${number}"]`)
  useLayoutEffect(() => {
    if (from !== undefined) line(from)?.scrollIntoView({ block: "center" })
  }, [from, path])
  useLayoutEffect(() => {
    if (!now) return
    const row = line(start + now.line)!
    const box = row.getBoundingClientRect()
    const place = pane.current!.getBoundingClientRect()
    // The bar covers the first lines.
    if (box.top < place.top + 48 || box.bottom > place.bottom) row.scrollIntoView({ block: "center" })
    row.querySelector("[data-now]")?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [now])

  const digits = String(start + lines.length).length
  // Lines get the same function for as long as they stand, so that a step from hit to hit draws two of them.
  const click = useRef(onLine)
  click.current = onLine
  const clicked = useRef((line: number, e: { shiftKey: boolean }) => click.current?.(line, e)).current
  return (
    <div className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col", className)}>
      {finding && (
        <FindBar
          words={words}
          exact={exact}
          at={Math.min(at, hits.length - 1)}
          count={hits.length}
          onWords={(words) => (setWords(words), setAt(0))}
          onExact={(exact) => (setExact(exact), setAt(0))}
          onStep={(by) => setAt((Math.min(at, hits.length - 1) + by + hits.length) % hits.length || 0)}
          onClose={() => {
            setFinding(false)
            pane.current!.focus({ preventScroll: true })
          }}
        />
      )}
      <div
        ref={pane}
        role="region"
        aria-label={path}
        tabIndex={0}
        className="pane flex-1 py-1.5 font-mono text-sm/5 outline-offset-[-2px] select-text"
      >
        <div className={cn("min-w-full", !wrap && "w-max")}>
          {lines.map((parts, i) => {
            const number = start + i
            return (
              <Line
                key={i}
                number={number}
                parts={parts}
                hits={byLine.get(i)}
                now={now?.line === i ? now : undefined}
                note={noted.get(number)}
                noting={noted.size > 0}
                marked={!!mark && number >= mark[0] && number <= mark[1]}
                digits={digits}
                wrap={wrap}
                onLine={onLine && clicked}
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}

const Line = memo(function Line({
  number,
  parts,
  hits,
  now,
  note,
  noting,
  marked,
  digits,
  wrap,
  onLine,
}: {
  number: number
  parts: readonly Part[]
  hits?: readonly Hit[]
  now?: Hit
  note?: string
  /** Whether any line has a note, so that all of them leave room for the bar. */
  noting: boolean
  marked: boolean
  digits: number
  wrap: boolean
  onLine?: (line: number, e: { shiftKey: boolean }) => void
}) {
  const look = cn("shrink-0 pl-3 text-right text-subtle-foreground select-none", noting ? "pr-2" : "pr-4")
  const width = { width: `calc(${digits}ch + ${noting ? 1.25 : 1.75}rem)` }
  return (
    <div
      data-line={number}
      className={cn(
        "flex pr-4 [contain-intrinsic-height:1.25rem] [content-visibility:auto]",
        marked && "bg-warning/12"
      )}
    >
      {onLine ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={"Line " + number}
          onClick={(e) => onLine(number, e)}
          className={cn(look, "hover:text-foreground")}
          style={width}
        >
          {number}
        </button>
      ) : (
        <span aria-hidden className={look} style={width}>
          {number}
        </span>
      )}
      {noting &&
        (note === undefined ? (
          <span className="mr-1.5 w-2.5 shrink-0" />
        ) : (
          <Popover>
            <PopoverTrigger
              tabIndex={-1}
              title={note}
              aria-label={`Note on line ${number}`}
              className="group/note mr-1.5 flex w-2.5 shrink-0 justify-center"
            >
              <span className="h-full w-0.5 bg-selection/60 group-hover/note:w-1 group-hover/note:bg-selection" />
            </PopoverTrigger>
            <PopoverContent
              side="right"
              align="start"
              collisionPadding={8}
              className="w-fit max-w-96 px-3 py-2 text-base whitespace-pre-line select-text"
            >
              {note}
            </PopoverContent>
          </Popover>
        ))}
      <span className={cn("min-w-0 flex-1", wrap ? "[overflow-wrap:anywhere] whitespace-pre-wrap" : "whitespace-pre")}>
        {hits ? <Found parts={parts} hits={hits} now={now} /> : parts.length ? <Colored parts={parts} /> : " "}
      </span>
    </div>
  )
})

function Found({ parts, hits, now }: { parts: readonly Part[]; hits: readonly Hit[]; now?: Hit }) {
  return (
    <>
      {hits.map((hit, i) => (
        <span key={i}>
          <Colored parts={cutParts(parts, hits[i - 1]?.to ?? 0, hit.from)} />
          <mark
            data-now={hit === now || undefined}
            className="rounded-sm bg-warning/25 text-inherit data-now:bg-warning/60 data-now:outline data-now:outline-warning"
          >
            <Colored parts={cutParts(parts, hit.from, hit.to)} />
          </mark>
        </span>
      ))}
      <Colored parts={cutParts(parts, hits.at(-1)!.to, Infinity)} />
    </>
  )
}
