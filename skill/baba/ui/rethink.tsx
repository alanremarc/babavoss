// Level 3 · Rethink: everything in a skill that asks for a second look, in one place and by whose word it is — the
// baba's diagnostics, the person's open winces, and what the person flagged. Each is a line; a diagnostic unfolds
// its reason where it stands, a flagged line zooms into what was flagged.
import { useState } from "react"
import { CheckIcon, ChevronRightIcon, RotateCcwIcon } from "lucide-react"
import { Button, Content, cn } from "babavoss/ui"
import { useTab } from "babavoss/ui"
import type { Diagnostic, SkillDetailView, Wince } from "../src/baba.ts"
import { flaggedOf, paths } from "../src/zoom.ts"
import { Anchor, Column, FlagToggle, Head, Kicker, Label, Rows, Run, ZoomRow, plural, useFlag } from "./parts.tsx"

const LINE = "flex items-baseline gap-2.5 rounded-md px-2 py-1.5"
const TURNS = "transition-transform motion-reduce:transition-none"
/** Where a line's second row starts: under its text, past the label column. */
const UNDER = "pr-2 pb-2 pl-[4.625rem]"

function DiagnosticLine({ skill, diagnostic }: { skill: SkillDetailView; diagnostic: Diagnostic }) {
  const [open, setOpen] = useState(false)
  const grounded = diagnostic.file !== undefined && skill.files.some((doc) => doc.file === diagnostic.file)

  return (
    <div className="rounded-md transition-colors hover:bg-foreground/[0.04] has-[button:focus-visible]:bg-foreground/[0.06]">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(LINE, "w-full text-start outline-none")}>
        <Label tone={diagnostic.severity === "warn" ? "text-warning" : undefined}>{diagnostic.severity === "warn" ? "warning" : "note"}</Label>
        <span className="min-w-0 flex-1 text-body text-pretty text-foreground">{diagnostic.summary}</span>
        <ChevronRightIcon aria-hidden className={cn("size-glyph shrink-0 self-center text-muted-foreground/60", TURNS, open && "rotate-90")} />
      </button>
      {open && (
        <div className={cn("flex flex-col gap-1.5", UNDER)}>
          <p className="text-meta text-pretty text-muted-foreground">
            <Run text={diagnostic.detail} />
          </p>
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-badge text-muted-foreground/80">{diagnostic.code}</span>
            {grounded && diagnostic.file !== undefined && (
              <Anchor slug={skill.slug} source={{ file: diagnostic.file, ...(diagnostic.line !== undefined ? { line: diagnostic.line } : {}) }} />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function WinceLine({ wince, onResolve }: { wince: Wince; onResolve: (by?: string) => void }) {
  const resolved = Boolean(wince.resolvedBy)
  const aside = [wince.kind, wince.context, resolved ? `resolved by ${wince.resolvedBy}` : "", wince.judge || wince.actor].filter(Boolean).join(" · ")

  return (
    <div className={cn(LINE, "group transition-colors hover:bg-foreground/[0.04]")}>
      <Label tone={resolved ? undefined : "text-warning"}>#{wince.id}</Label>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className={cn("text-body text-pretty", resolved ? "text-muted-foreground line-through decoration-muted-foreground/40" : "text-foreground")}>
          {wince.text}
        </p>
        {aside && <p className="text-meta text-muted-foreground">{aside}</p>}
      </div>
      {resolved ? (
        <Button variant="ghost" size="icon-xs" tip="Reopen this wince" className="self-center" onClick={() => onResolve("")}>
          <RotateCcwIcon />
        </Button>
      ) : (
        <Button variant="ghost" size="icon-xs" tip="Resolve as distilled" className="self-center" onClick={() => onResolve()}>
          <CheckIcon />
        </Button>
      )}
    </div>
  )
}

export function RethinkLevel({ skill }: { skill: SkillDetailView }) {
  const { call } = useTab()
  const flag = useFlag(skill.slug)
  const [showResolved, setShowResolved] = useState(false)
  const open = skill.winces.filter((w) => !w.resolvedBy)
  const resolved = skill.winces.filter((w) => Boolean(w.resolvedBy))
  const flagged = flaggedOf(skill)
  const total = skill.diagnostics.filter((d) => d.severity === "warn").length + open.length + flagged.length
  const resolve = (id: number, by?: string) =>
    void call(paths.skill(skill.slug), "resolve_wince", by === undefined ? { slug: skill.slug, id } : { slug: skill.slug, id, by })

  return (
    <Content.Prose>
      <Column>
        <header className="flex flex-col gap-1.5">
          <Kicker tone={total > 0 ? "text-warning" : undefined}>Rethink</Kicker>
          <h2 className="text-title font-semibold tracking-tight text-foreground">
            {total > 0 ? `${plural(total, "thing")} to rethink` : "Nothing waits to be rethought"}
          </h2>
        </header>

        <div className="flex flex-col gap-4">
          {skill.diagnostics.length > 0 && (
            <section className="flex flex-col">
              <Head title="The baba's diagnostics" count={skill.diagnostics.length} />
              <Rows>
                {skill.diagnostics.map((diagnostic, index) => (
                  <DiagnosticLine key={`${diagnostic.code}-${index}`} skill={skill} diagnostic={diagnostic} />
                ))}
              </Rows>
            </section>
          )}

          {skill.winces.length > 0 && (
            <section className="flex flex-col">
              <Head title="Your winces" count={open.length} />
              <Rows>
                {open.map((wince) => (
                  <WinceLine key={wince.id} wince={wince} onResolve={(by) => resolve(wince.id, by)} />
                ))}
                {resolved.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={showResolved}
                    onClick={() => setShowResolved(!showResolved)}
                    className={cn(LINE, "text-start text-meta text-muted-foreground outline-none hover:text-foreground focus-visible:bg-foreground/[0.06]")}
                  >
                    <span className="w-14 shrink-0" />
                    <span>{resolved.length} resolved</span>
                    <ChevronRightIcon aria-hidden className={cn("size-glyph self-center", TURNS, showResolved && "rotate-90")} />
                  </button>
                )}
                {showResolved && resolved.map((wince) => <WinceLine key={wince.id} wince={wince} onResolve={(by) => resolve(wince.id, by)} />)}
              </Rows>
            </section>
          )}

          {flagged.length > 0 && (
            <section className="flex flex-col">
              <Head title="Flagged by you" count={flagged.length} />
              <Rows>
                {flagged.map((item) => (
                  <ZoomRow
                    key={`${item.section}-${item.id}`}
                    to={item.at}
                    leading={<Label>{item.section}</Label>}
                    title={<Run text={item.headline} />}
                    action={<FlagToggle flagged label={item.headline} onToggle={() => flag(item.section, item.id)} />}
                  />
                ))}
              </Rows>
            </section>
          )}
        </div>
      </Column>
    </Content.Prose>
  )
}
