// One document to read or line by line, at the passage that the address names.
import { useLayoutEffect, useRef } from "react"
import { Button, cn, Scroll, update } from "voss"
import type { documentIndex } from "./document.ts"
import { openFile } from "./navigation.tsx"
import { Reading } from "./reading.tsx"

export function Paper({
  path,
  files,
  lines,
  index,
  line,
  selected,
  query,
  source,
  jump,
  onSection,
}: {
  path: string
  files: Record<string, string>
  lines: readonly string[]
  index: ReturnType<typeof documentIndex>
  line: string
  /** Whether the file has that line. */
  selected: boolean
  query: string
  source: boolean
  jump: (line: string) => void
  /** Called with the line of the heading that is in view. */
  onSection: (line: string) => void
}) {
  const number = Number(line)
  const pane = useRef<HTMLDivElement>(null)
  const anchors = useRef<HTMLElement[]>([])
  function trackHeading() {
    const root = pane.current!
    const top = root.getBoundingClientRect().top + 72
    const active = anchors.current.findLast((el) => el.getBoundingClientRect().top <= top)
    onSection(active?.dataset.line ?? "")
  }
  useLayoutEffect(() => {
    const root = pane.current!
    const headingLines = new Set(index.headings.map((h) => h.line))
    anchors.current = Array.from(
      root.querySelectorAll<HTMLElement>(source ? "button[data-line]" : "article :is(h1,h2,h3,h4,h5,h6)")
    ).filter((el) => headingLines.has(Number(el.dataset.line)))
    root.scrollTop = 0
    const target = source
      ? root.querySelector<HTMLElement>(selected ? ".active" : "[data-match]")
      : selected
        ? Array.from(root.querySelectorAll<HTMLElement>("[data-line]")).findLast(
            (el) => Number(el.dataset.line) <= number && Number(el.dataset.end) >= number
          )
        : undefined
    if (target) {
      if (!source) target.classList.add("passage")
      root.scrollTop = target.getBoundingClientRect().top - root.getBoundingClientRect().top - 40
    }
    trackHeading()
    return () => target?.classList.remove("passage")
  }, [number, path, query, index, source])
  return (
    <Scroll id="source" ref={pane} onScroll={trackHeading}>
      {line && !selected && (
        <p role="status" className="missing-line">
          Line {line} unavailable{" "}
          <Button variant="ghost" onClick={() => update({ line: null })}>
            Clear selection
          </Button>
        </p>
      )}
      {source ? (
        <div
          className="lines"
          onKeyDown={(e) => {
            if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
            e.preventDefault()
            const b = e.target as HTMLButtonElement
            const next = e.key === "ArrowUp" ? b.previousElementSibling : b.nextElementSibling
            if (next instanceof HTMLElement) next.focus()
          }}
        >
          {lines.map((text, i) => {
            const match = !!query && text.toLowerCase().includes(query.toLowerCase())
            return (
              <button
                key={i}
                data-line={i + 1}
                type="button"
                className={cn(/^#{1,6} /.test(text) && "heading", number === i + 1 && "active")}
                aria-pressed={i + 1 === number}
                data-match={match || undefined}
                tabIndex={i + 1 === (selected ? number : 1) ? 0 : -1}
                onClick={() => jump(String(i + 1))}
              >
                <span>{i + 1}</span>
                <span>{text || " "}</span>
              </button>
            )
          })}
        </div>
      ) : (
        <Reading
          path={path}
          files={files}
          markdown={index.markdown}
          description={index.description}
          follow={openFile}
        />
      )}
    </Scroll>
  )
}
