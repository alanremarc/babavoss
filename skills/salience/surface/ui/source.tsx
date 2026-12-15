// Level 5 · Source: the promptware file itself, opened at the line a framing or a primitive is grounded in. What the
// parser reads as salient stands in full contrast and the mechanics recede, so the file's salience density is seen
// before a line is read; the grounded block is marked, and a line that grounds something is the way back out to it.
import { useEffect, useMemo, useRef } from "react"
import { Content, cn } from "babavoss/kit"
import { useTab } from "babavoss/ui"
import type { LineKind, PromptDoc, SkillDetailView } from "../src/surface.ts"
import { framingKey, groundedPath, headlineOf, type Grounded } from "../src/zoom.ts"
import { RING } from "./parts.tsx"

const SALIENT: ReadonlySet<LineKind> = new Set<LineKind>(["framing", "gate", "attend", "mute", "leap", "taste", "boundary"])
const CONTINUES = /^(?:\s{2,}|\t)/

const splitLines = (text: string): string[] => {
  if (!text) return []

  const lines = text.replace(/\r\n/g, "\n").split("\n")

  return lines[lines.length - 1] === "" ? lines.slice(0, -1) : lines
}

/** What each line of the file grounds, by line number: the way out of the source to that framing or primitive. */
function anchorsOf(skill: SkillDetailView, file: string): Map<number, { to: string; label: string }> {
  const anchors = new Map<number, { to: string; label: string }>()
  const add = (source: { file: string; line?: number } | undefined, grounded: Grounded, label: string) => {
    if (source?.file === file && source.line !== undefined) anchors.set(source.line, { to: groundedPath(skill.slug, grounded), label })
  }

  for (const framing of skill.framings) add(framing.source, { kind: "framing", id: framing.id }, framing.name)
  for (const sit of skill.situations ?? []) add(sit.source, { kind: "framing", id: framingKey(skill, sit.framing) }, sit.when)
  for (const item of skill.cues) add(item.source, { kind: "primitive", section: "cue", id: item.id }, headlineOf({ section: "cue", item }))
  for (const item of skill.leaps) add(item.source, { kind: "primitive", section: "leap", id: item.id }, headlineOf({ section: "leap", item }))
  for (const item of skill.taste) add(item.source, { kind: "primitive", section: "taste", id: item.id }, headlineOf({ section: "taste", item }))

  return anchors
}

/** The lines one grounded thing spans from `line`: its own, then its continuations of the same kind. */
function blockFrom(lines: string[], kinds: LineKind[] | undefined, line: number | undefined): [number, number] | undefined {
  if (line === undefined || line < 1 || line > lines.length) return undefined

  const kind = kinds?.[line - 1]
  let end = line

  if (!kind || !SALIENT.has(kind)) return [line, end]
  while (end < lines.length && kinds?.[end] === kind && (kind === "framing" || kind === "boundary" || CONTINUES.test(lines[end]!))) end += 1

  return [line, end]
}

export function SourceLevel({ skill, doc, line, dim }: { skill: SkillDetailView; doc: PromptDoc; line?: number; dim: boolean }) {
  const { navigate } = useTab()
  const target = useRef<HTMLDivElement>(null)
  const lines = useMemo(() => splitLines(doc.text), [doc.text])
  const anchors = useMemo(() => anchorsOf(skill, doc.file), [skill, doc.file])
  const block = useMemo(() => blockFrom(lines, doc.kinds, line), [lines, doc.kinds, line])
  const unmapped = useMemo(
    () => new Set(skill.budget.unmappedHeadings.filter((heading) => heading.file === doc.file).map((heading) => heading.line)),
    [skill.budget.unmappedHeadings, doc.file],
  )
  const deadHeadings = useMemo(
    () => new Set(skill.diagnostics.filter((d) => d.code === "dead-heading" && d.file === doc.file && d.line !== undefined).map((d) => d.line!)),
    [skill.diagnostics, doc.file],
  )
  const recede = dim && (doc.kinds ?? []).some((kind) => SALIENT.has(kind))

  useEffect(() => {
    target.current?.scrollIntoView({ block: "center" })
  }, [doc.file, line])

  return (
    <Content.Stage label={`${doc.file} source`}>
      <div className="min-h-0 flex-1 overflow-y-auto py-3">
        <div className="mx-auto w-full max-w-4xl font-mono text-meta leading-5">
          {lines.map((text, index) => {
            const n = index + 1
            const kind = doc.kinds?.[index]
            const salient = kind !== undefined && SALIENT.has(kind)
            const marked = block !== undefined && n >= block[0] && n <= block[1]
            const anchor = anchors.get(n)
            const number = "w-6 shrink-0 text-end text-badge leading-5 tabular-nums select-none"

            return (
              <div key={n} ref={n === line ? target : undefined} className={cn("flex items-baseline gap-2.5 pr-4 pl-1.5", marked && "bg-warning/10")}>
                <span aria-hidden className={cn("w-0.5 shrink-0 self-stretch", marked ? "bg-warning" : salient ? "bg-foreground/25" : "bg-transparent")} />
                {anchor ? (
                  <button
                    type="button"
                    title={`Zoom out to: ${anchor.label}`}
                    onClick={() => navigate(anchor.to)}
                    className={cn(number, "cursor-pointer rounded-sm text-foreground/70 underline-offset-2 hover:text-foreground hover:underline", RING)}
                  >
                    {n}
                  </button>
                ) : (
                  <span className={cn(number, "text-muted-foreground/50")}>{n}</span>
                )}
                <span
                  className={cn(
                    "min-w-0 flex-1 break-words whitespace-pre-wrap",
                    salient || marked ? "text-foreground" : recede && kind !== "heading" ? "text-muted-foreground/70" : "text-foreground/80",
                  )}
                >
                  {text || " "}
                  {unmapped.has(n) && <span className="ml-2 font-sans text-badge font-medium text-warning">unmapped</span>}
                  {deadHeadings.has(n) && <span className="ml-2 font-sans text-badge font-medium text-warning">dead heading</span>}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </Content.Stage>
  )
}
