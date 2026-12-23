// The design of the home as one sheet: every section as it reads now, or only what differs from the base

import { memo, useState } from "react"
import { Button, Content, Textarea } from "babavoss/ui"
import { DOT, type PageFacts, type ProposalFact, type Run, type SectionFact } from "./facts.ts"
import { diffLines } from "./lines.ts"

export type Mode = "design" | "changes"

const GUTTER: Record<string, string> = {
  changed: "bg-warning",
  new: "bg-success",
  removed: "bg-destructive",
}

function Standing({ standing }: { standing: string }) {
  return standing === "same" || standing === "unknown" ? null : <span className="shrink-0 text-meta text-muted-foreground">{standing}</span>
}

function Editor({ section, run, onClose }: { section: SectionFact; run: Run; onClose: () => void }) {
  const [text, setText] = useState(section.text)
  const [reason, setReason] = useState<string | null>(null)
  const save = async () => {
    const refused = await run("edit", { section: section.key, text, rev: section.rev })

    setReason(refused)
    if (!refused) {
      onClose()
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Textarea autoFocus value={text} className="font-mono text-body" onChange={(e) => setText(e.target.value)} />
      <div className="flex items-center gap-1">
        <Button size="sm" disabled={text.trim() === section.text} onClick={() => void save()}>
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {reason && <p className="min-w-0 text-meta text-destructive">{reason}</p>}
      </div>
    </div>
  )
}

const SectionBlock = memo(function SectionBlock({
  section,
  about,
  canEdit,
  run,
  onPick,
}: {
  section: SectionFact
  about: readonly ProposalFact[]
  canEdit: boolean
  run: Run
  onPick: (id: number) => void
}) {
  const [editing, setEditing] = useState(false)
  const top = section.key === "top"

  return (
    <section id={`section-${section.key}`} className="group relative scroll-mt-4 py-3 pl-4">
      <span aria-hidden className={`absolute inset-y-3 left-0 w-0.5 rounded-full ${GUTTER[section.standing] ?? "bg-transparent"}`} />
      <header className="flex min-h-7 items-center gap-2">
        <h2 className={`min-w-0 truncate font-semibold tracking-tight text-foreground ${top ? "text-figure" : "text-title"}`}>{section.heading}</h2>
        <Standing standing={section.standing} />
        <span className="flex-1" />
        {canEdit && !editing && (
          <Button
            variant="ghost"
            size="xs"
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            onClick={() => setEditing(true)}
          >
            Edit
          </Button>
        )}
      </header>
      {about.map((p) => (
        <button
          key={p.id}
          type="button"
          className="flex w-full items-start gap-2 py-0.5 text-start text-body text-muted-foreground hover:text-foreground"
          onClick={() => onPick(p.id)}
        >
          <span aria-hidden className={`mt-1.5 size-1.5 shrink-0 rounded-full ${DOT[p.status]}`} />
          <span className="min-w-0 flex-1">{p.text}</span>
        </button>
      ))}
      <div className="pt-1">
        {editing ? <Editor section={section} run={run} onClose={() => setEditing(false)} /> : <Content.Markdown text={section.text} />}
      </div>
    </section>
  )
})

function ChangeBlock({ heading, standing, was, now }: { heading: string; standing: string; was: string; now: string }) {
  return (
    <section className="relative py-3 pl-4">
      <span aria-hidden className={`absolute inset-y-3 left-0 w-0.5 rounded-full ${GUTTER[standing] ?? "bg-transparent"}`} />
      <header className="flex min-h-7 items-center gap-2">
        <h2 className="min-w-0 truncate text-title font-semibold tracking-tight text-foreground">{heading}</h2>
        <Standing standing={standing} />
      </header>
      <div className="pt-1 font-mono text-body">
        {diffLines(was, now).map((line, i) => (
          <div
            key={i}
            className={
              line.kind === "came"
                ? "flex gap-2 bg-success/10 px-1 text-foreground"
                : line.kind === "gone"
                  ? "flex gap-2 bg-destructive/10 px-1 text-muted-foreground"
                  : "flex gap-2 px-1 text-muted-foreground"
            }
          >
            <span aria-hidden className="w-2 shrink-0 select-none">
              {line.kind === "came" ? "+" : line.kind === "gone" ? "−" : ""}
            </span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap">{line.text || " "}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

export function DesignSheet({
  facts,
  mode,
  offered,
  run,
  onPick,
}: {
  facts: PageFacts
  mode: Mode
  offered: ReadonlySet<string>
  run: Run
  onPick: (id: number) => void
}) {
  if (facts.sections.length === 0) {
    return <Content.Empty title="No design here">{facts.problem ?? facts.design}</Content.Empty>
  }
  const differing = facts.sections.filter((s) => s.standing === "changed" || s.standing === "new")

  if (mode === "changes" && differing.length + facts.removed.length === 0) {
    return <Content.Empty title="Nothing differs">The design reads as it does on {facts.base}.</Content.Empty>
  }

  return (
    <div className="stable-gutter min-h-0 flex-1 overflow-y-auto">
      <article className="mx-auto flex max-w-3xl flex-col px-6 pt-3 pb-16">
        {mode === "design"
          ? facts.sections.map((s) => (
              <SectionBlock
                key={s.key}
                section={s}
                about={facts.list.filter((p) => p.section === s.key)}
                canEdit={offered.has("edit")}
                run={run}
                onPick={onPick}
              />
            ))
          : [
              ...differing.map((s) => <ChangeBlock key={s.key} heading={s.heading} standing={s.standing} was={s.was ?? ""} now={s.text} />),
              ...facts.removed.map((s) => <ChangeBlock key={`removed-${s.key}`} heading={s.heading} standing="removed" was={s.was} now="" />),
            ]}
      </article>
    </div>
  )
}
