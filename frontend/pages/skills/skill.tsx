// Level 2 · Skill: standing framing hero, situation gates topology, rethink diagnostics, promptware files, and boundary

import { useContext } from "react"
import { cn, Content } from "babavoss/ui"
import type { Framing, SkillDetailView } from "../../../sdk/contracts/index.ts"
import { firstSentence, plural } from "../../core/words.ts"
import { countIn, flaggedOf, paths, UNSCOPED } from "../../core/zoom.ts"
import { useStudio } from "../../tab/context.ts"
import { CameFromContext, Clamp, Column, Gate, Head, Kicker, Label, Rows, Run, STRUCK, ZoomRow } from "./parts.tsx"

/** What a skill's promptware suffers from, in a few words. */
function hurtNote(counts: { readonly warnings: number; readonly flagged: number }): string {
  return [
    counts.warnings > 0 ? plural(counts.warnings, "warning") : "",
    counts.flagged > 0 ? `${counts.flagged} flagged` : "",
  ]
    .filter(Boolean)
    .join(" · ")
}

function Standing({ skill, framing, colliding }: { readonly skill: SkillDetailView; readonly framing: Framing; readonly colliding: boolean }) {
  const { navigate } = useStudio()
  const to = paths.framing(skill.slug, framing.id)
  const last = useContext(CameFromContext).has(to)
  const count = countIn(skill, framing.id)

  return (
    <Rows>
      <button
        type="button"
        data-zoom-row=""
        data-route={to}
        onClick={() => navigate(to)}
        className={cn(
          "flex cursor-pointer flex-col gap-1.5 rounded-md px-2 py-2 text-start outline-none transition-colors",
          "hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.06]",
          last && "bg-foreground/[0.04]",
        )}
      >
        <span className="flex items-baseline gap-2">
          <Kicker tone={colliding || framing.metrics?.overloaded ? "text-warning" : undefined}>Standing framing</Kicker>
          {count > 0 && (
            <span className={cn("ml-auto font-mono text-meta tabular-nums", framing.metrics?.overloaded ? "text-warning" : "text-muted-foreground")}>
              {plural(count, "primitive")}
            </span>
          )}
        </span>
        <span className={cn("text-title font-semibold tracking-tight", framing.flagged ? STRUCK : "text-foreground")}>
          <Run text={framing.name} />
        </span>
        <span className="text-large text-pretty text-foreground/80">
          <Run text={firstSentence(skill.thesis || framing.stance)} />
        </span>
      </button>
    </Rows>
  )
}

function Unmapped({ skill }: { readonly skill: SkillDetailView }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Kicker>{skill.draft ? "Unbound draft" : "Unmapped"}</Kicker>
      <p className="text-title font-semibold tracking-tight text-foreground">{skill.draft ? "Nothing written yet" : "Plain prose"}</p>
      <p className="text-large text-pretty text-foreground/80">
        {skill.draft
          ? "No files on disk and nothing drafted: its framings, cues, leaps and taste appear here as they are written."
          : "Nothing here is written in Salience GFM, so there is no framing, cue, leap or taste to read: only its source."}
      </p>
    </div>
  )
}

export function SkillLevel({ skill }: { readonly skill: SkillDetailView }) {
  const standing = skill.framings.find((framing) => framing.gate === "always")
  const gated = skill.framings.filter((framing) => framing !== standing)
  const unscoped = countIn(skill, UNSCOPED)
  const colliding = skill.framings.filter((framing) => framing.gate === "always").length > 1

  const warnings = skill.diagnostics.filter((d) => d.severity === "warn").length
  const notes = skill.diagnostics.length - warnings
  const flagged = flaggedOf(skill).length
  const hurts = warnings + flagged > 0
  const rethink = [hurtNote({ warnings, flagged }), notes > 0 ? plural(notes, "note") : ""]
    .filter(Boolean)
    .join(" · ")

  const references = skill.files.length - 1
  const { rootLines, gatedLines } = skill.budget

  return (
    <Content.Prose>
      <Column>
        {standing ? (
          <Standing skill={skill} framing={standing} colliding={colliding} />
        ) : skill.mapped ? (
          skill.thesis && (
            <p className="text-large text-pretty text-foreground/80">
              <Run text={skill.thesis} />
            </p>
          )
        ) : (
          <Unmapped skill={skill} />
        )}

        {gated.length + unscoped > 0 && (
          <section className="flex flex-col">
            <Head title="Situation gates" count={gated.length} />
            <Rows>
              {gated.map((framing) => {
                const count = countIn(skill, framing.id)
                const overloaded = framing.metrics?.overloaded

                return (
                  <ZoomRow
                    key={framing.id}
                    to={paths.framing(skill.slug, framing.id)}
                    leading={<Gate gate={framing.gate} colliding={colliding} />}
                    title={<Run text={framing.name} />}
                    subtitle={framing.when ? <Run text={framing.when} /> : undefined}
                    meta={count > 0 ? <span className={cn(overloaded && "text-warning")}>{count}</span> : undefined}
                    struck={framing.flagged}
                  />
                )
              })}
              {unscoped > 0 && (
                <ZoomRow
                  to={paths.framing(skill.slug, UNSCOPED)}
                  leading={<Label>unscoped</Label>}
                  title="Outside any framing"
                  meta={unscoped}
                />
              )}
            </Rows>
          </section>
        )}

        <section className="flex flex-col border-t border-border/60 pt-2">
          <Rows>
            {rethink && (
              <ZoomRow
                to={paths.rethink(skill.slug)}
                leading={<Label tone={hurts ? "text-warning" : undefined}>rethink</Label>}
                title={<span className={cn(hurts ? "text-foreground" : "text-muted-foreground")}>{rethink}</span>}
              />
            )}
            {skill.files.length > 0 && (
              <ZoomRow
                to={paths.source(skill.slug, skill.files[0]!.file)}
                leading={<Label>source</Label>}
                title={
                  <span className="font-mono text-meta">
                    SKILL.md{references > 0 ? ` + ${plural(references, "reference")}` : ""}
                  </span>
                }
                meta={
                  <span>
                    {rootLines}L{gatedLines > 0 ? ` · ${gatedLines}L gated` : ""}
                  </span>
                }
              />
            )}
            {skill.boundary && (
              <div className="flex items-baseline gap-2.5 px-2 py-1.5">
                <Label>boundary</Label>
                <div className="min-w-0 flex-1 text-body text-muted-foreground">
                  <Clamp text={skill.boundary} />
                </div>
              </div>
            )}
          </Rows>
        </section>
      </Column>
    </Content.Prose>
  )
}
