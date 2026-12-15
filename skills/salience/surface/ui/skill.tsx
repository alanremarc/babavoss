// Level 2 · Skill: the posture the skill always holds, as one sentence, then its gate topology, a line a framing, each
// with the situation that loads it. What hurts, the promptware files and the boundary are one labelled line each.
import { useContext } from "react"
import { Content, cn } from "babavoss/kit"
import { useTab } from "babavoss/ui"
import type { Framing, SkillDetailView } from "../src/surface.ts"
import { flaggedOf, paths, scopeOf, sequenceOf, UNSCOPED } from "../src/zoom.ts"
import { CameFromContext, Clamp, Column, Gate, Head, Kicker, Label, Rows, Run, STRUCK, ZoomRow, firstSentence, plural } from "./parts.tsx"
import { hurtNote } from "./workspace.tsx"

const countIn = (skill: SkillDetailView, id: string): number => {
  const scope = scopeOf(skill, id)

  return scope ? sequenceOf(scope).length : 0
}

/** The standing framing as the page's hero: its name and the shift it asks, itself the way into its primitives. */
function Standing({ skill, framing, colliding }: { skill: SkillDetailView; framing: Framing; colliding: boolean }) {
  const { navigate } = useTab()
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
          {(count > 0 || framing.metrics) && (
            <span className={cn("ml-auto font-mono text-meta tabular-nums", framing.metrics?.overloaded ? "text-warning" : "text-muted-foreground")}>
              {count > 0 ? plural(count, "primitive") : ""}
              {count > 0 && framing.metrics ? " · " : ""}
              {framing.metrics ? `${framing.metrics.contrast}%` : ""}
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

/** A skill with nothing mapped says so in the hero's place, and why. */
function Unmapped({ skill }: { skill: SkillDetailView }) {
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

export function SkillLevel({ skill }: { skill: SkillDetailView }) {
  const standing = skill.framings.find((framing) => framing.gate === "always")
  const gated = skill.framings.filter((framing) => framing !== standing)
  const unscoped = countIn(skill, UNSCOPED)
  const colliding = skill.framings.filter((framing) => framing.gate === "always").length > 1

  const warnings = skill.diagnostics.filter((d) => d.severity === "warn").length
  const notes = skill.diagnostics.length - warnings
  const openWinces = skill.winces.filter((w) => !w.resolvedBy).length
  const resolved = skill.winces.length - openWinces
  const flagged = flaggedOf(skill).length
  const hurts = warnings + openWinces + flagged > 0
  const rethink = [hurtNote({ warnings, openWinces, flagged }), notes > 0 ? plural(notes, "note") : "", !hurts && resolved > 0 ? `${resolved} resolved` : ""]
    .filter(Boolean)
    .join(" · ")

  const references = skill.files.length - 1
  const { rootLines, gatedLines, contrast } = skill.budget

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
                    meta={
                      framing.metrics ? (
                        <span className={cn(overloaded && "text-warning")}>
                          {count > 0 ? `${count} · ` : ""}
                          {framing.metrics.contrast}%
                        </span>
                      ) : count > 0 ? (
                        count
                      ) : undefined
                    }
                    struck={framing.flagged}
                    hint={
                      framing.metrics
                        ? `${plural(count, "primitive")} · ${framing.metrics.contrast}% contrast${overloaded ? " (aperture overloaded)" : ""}`
                        : count > 0
                          ? plural(count, "primitive")
                          : undefined
                    }
                  />
                )
              })}
              {unscoped > 0 && (
                <ZoomRow
                  to={paths.framing(skill.slug, UNSCOPED)}
                  leading={<Label>none</Label>}
                  title="Unscoped"
                  subtitle="Primitives outside any framing"
                  meta={unscoped}
                />
              )}
            </Rows>
          </section>
        )}

        {(rethink || skill.files.length > 0 || skill.boundary) && (
          <section className="border-t border-border/60 pt-2">
            <Rows>
              {rethink && (
                <ZoomRow to={paths.rethink(skill.slug)} leading={<Label tone={hurts ? "text-warning" : undefined}>rethink</Label>} title={rethink} />
              )}
              {skill.files.length > 0 && (
                <ZoomRow
                  to={paths.source(skill.slug, skill.files[0]!.file)}
                  leading={<Label>source</Label>}
                  title={references > 0 ? `SKILL.md + ${plural(references, "reference")}` : skill.files[0]!.file}
                  subtitle={
                    <span className="tabular-nums">
                      {rootLines}L always{gatedLines > 0 ? ` · ${gatedLines}L gated` : ""}
                      {skill.mapped ? ` · ${contrast}% contrast` : ""}
                    </span>
                  }
                />
              )}
              {skill.boundary && (
                <div className="flex items-baseline gap-2.5 px-2 py-1.5">
                  <Label>boundary</Label>
                  <Clamp text={skill.boundary} className="min-w-0 flex-1 text-meta text-muted-foreground" />
                </div>
              )}
            </Rows>
          </section>
        )}
      </Column>
    </Content.Prose>
  )
}
