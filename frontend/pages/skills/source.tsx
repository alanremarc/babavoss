// Level 5 · Source: raw promptware file with line numbers, salient density highlighting, Dim mechanics toggle, and zoom-out anchors

import { useEffect, useMemo, useRef } from "react"
import { cn, Content } from "babavoss/ui"
import type { PromptDoc, SkillDetailView } from "../../../sdk/contracts/index.ts"
import { anchorsOf, blockFrom, SALIENT, splitLines } from "../../core/promptware-source.ts"
import { RING } from "../../parts/ring.ts"
import { useStudio } from "../../tab/context.ts"

export function SourceLevel({
  skill,
  doc,
  line,
  dim,
}: {
  readonly skill: SkillDetailView
  readonly doc: PromptDoc
  readonly line?: number
  readonly dim: boolean
}) {
  const { navigate } = useStudio()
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
