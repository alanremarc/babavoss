// Level 3 · Framing: one situational framing whole — its gate, the situation that loads it, its stance — and under it
// the primitives scoped to it as headlines only, grouped by situational moment (`## <When>`) or pivoted by operator.
import type { ReactNode } from "react"
import { Content, cn, usePref } from "babavoss/ui"
import type { GateKind, SkillDetailView } from "../src/baba.ts"
import { headlineOf, kindOf, paths, sequenceOf, situationsOf, type Primitive, type Scope } from "../src/zoom.ts"
import { Anchor, Column, FlagToggle, Head, Kicker, Label, RING, Rows, Run, STRUCK, ZoomRow, useFlag } from "./parts.tsx"
import { skillsPref } from "./prefs.ts"

const GATE_KICKER: Record<GateKind, string> = {
  always: "Standing framing · always loaded",
  reference: "Framing · behind a reference gate",
  lens: "Framing · held by a standpoint lens",
  member: "Framing · held by a standpoint lens",
  surface: "Framing · bound to a baba",
}

const GROUPS = [
  { kind: "attend", title: "Attend" },
  { kind: "mute", title: "Mute" },
  { kind: "leap", title: "Leaps" },
  { kind: "taste", title: "Taste" },
] as const

const OPERATOR_TONE = {
  attend: "text-success",
  mute: "text-destructive",
  leap: "text-warning",
  taste: "text-primary/90",
} as const

type FramingAxis = "moments" | "operators"

function AxisToggle({ axis, onChange }: { axis: FramingAxis; onChange: (next: FramingAxis) => void }) {
  return (
    <div role="group" aria-label="Group primitives by" className="flex items-center gap-1 font-mono text-badge tracking-wide uppercase">
      {(["moments", "operators"] as const).map((option, idx) => (
        <span key={option} className="flex items-center gap-1">
          {idx > 0 && <span aria-hidden className="text-muted-foreground/40">/</span>}
          <button
            type="button"
            aria-pressed={axis === option}
            onClick={() => onChange(option)}
            className={cn(
              "cursor-pointer rounded-sm px-1 py-0.5 transition-colors",
              RING,
              axis === option ? "text-foreground font-semibold" : "text-muted-foreground/70 hover:text-foreground",
            )}
          >
            {option}
          </button>
        </span>
      ))}
    </div>
  )
}

/** A primitive's one line: a taste axis reads as what wins over what is sacrificed. */
export function Headline({ primitive }: { primitive: Primitive }): ReactNode {
  if (primitive.section !== "taste") return <Run text={headlineOf(primitive)} />

  return (
    <>
      <Run text={primitive.item.winner} />
      <span className="px-1.5 font-mono text-meta text-muted-foreground/80">&gt;</span>
      <Run text={primitive.item.loser} className="text-muted-foreground" />
    </>
  )
}

export function FramingLevel({ skill, scope }: { skill: SkillDetailView; scope: Scope }) {
  const flag = useFlag(skill.slug)
  const [axis, setAxis] = usePref<FramingAxis>(skillsPref("framingAxis"), "moments")
  const { framing } = scope
  const primitives = sequenceOf(scope)
  const moments = situationsOf(scope)
  const hasMoments = moments.some((m) => m.when !== "")
  const byMoments = hasMoments && axis === "moments"
  const colliding = framing?.gate === "always" && skill.framings.filter((f) => f.gate === "always").length > 1
  const grounded = framing?.source && skill.files.some((doc) => doc.file === framing.source?.file) ? framing.source : undefined

  return (
    <Content.Prose>
      <Column>
        <header className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <Kicker tone={colliding || framing?.metrics?.overloaded ? "text-warning" : undefined}>{framing ? GATE_KICKER[framing.gate] : "Unscoped"}</Kicker>
            {framing && (
              <span className="ml-auto flex items-center gap-1.5">
                {framing.metrics && (
                  <span className={cn("font-mono text-badge tabular-nums", framing.metrics.overloaded ? "text-warning" : "text-muted-foreground")}>
                    {framing.metrics.contrast}% contrast
                    {framing.metrics.windowLines > 0 ? ` · ${framing.metrics.windowLines}L window` : ""}
                  </span>
                )}
                {grounded && <Anchor slug={skill.slug} source={grounded} />}
                <FlagToggle flagged={framing.flagged} label={`the framing ${framing.name}`} quiet={false} onToggle={() => flag("framing", framing.id)} />
              </span>
            )}
          </div>
          <h2 className={cn("text-title font-semibold tracking-tight", framing?.flagged ? STRUCK : "text-foreground")}>
            <Run text={framing?.name ?? "Outside any framing"} />
          </h2>
          {framing && framing.gate !== "always" && framing.when && (
            <p className="text-meta text-muted-foreground">
              <span className="mr-1.5 font-mono text-badge tracking-wide uppercase">when</span>
              <Run text={framing.when} />
            </p>
          )}
          {framing?.stance && (
            <p className="pt-1 text-large text-pretty text-foreground/85">
              <Run text={framing.stance} />
            </p>
          )}
        </header>

        {primitives.length === 0 ? (
          <p className="text-meta text-muted-foreground">No cue, leap or taste is scoped to this framing: its stance is all it says.</p>
        ) : byMoments ? (
          <div className="flex flex-col gap-4">
            {moments.map((moment, idx) => {
              const momentSource = moment.source && skill.files.some((doc) => doc.file === moment.source?.file) ? moment.source : undefined

              return (
                <section key={moment.id} className="flex flex-col">
                  <Head title={moment.when ? <Run text={moment.when} /> : "Standing"} count={moment.primitives.length}>
                    {momentSource && <Anchor slug={skill.slug} source={momentSource} />}
                    {idx === 0 && <AxisToggle axis={axis} onChange={setAxis} />}
                  </Head>
                  <Rows>
                    {moment.primitives.map((p) => {
                      const kind = kindOf(p)

                      return (
                        <ZoomRow
                          key={p.item.id}
                          to={paths.primitive(skill.slug, p.section, p.item.id)}
                          leading={<Label tone={OPERATOR_TONE[kind]}>{kind}</Label>}
                          title={<Headline primitive={p} />}
                          struck={p.item.flagged}
                          action={<FlagToggle flagged={p.item.flagged} label={headlineOf(p)} onToggle={() => flag(p.section, p.item.id)} />}
                        />
                      )
                    })}
                  </Rows>
                </section>
              )
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {(() => {
              let firstRendered = false

              return GROUPS.map((group) => {
                const items = primitives.filter((p) => kindOf(p) === group.kind)

                if (items.length === 0) return null

                const showToggle = hasMoments && !firstRendered

                firstRendered = true

                return (
                  <section key={group.kind} className="flex flex-col">
                    <Head title={group.title} count={items.length}>
                      {showToggle && <AxisToggle axis={axis} onChange={setAxis} />}
                    </Head>
                    <Rows>
                      {items.map((p) => (
                        <ZoomRow
                          key={p.item.id}
                          to={paths.primitive(skill.slug, p.section, p.item.id)}
                          title={<Headline primitive={p} />}
                          subtitle={p.item.situation ? <Run text={p.item.situation} /> : undefined}
                          struck={p.item.flagged}
                          action={<FlagToggle flagged={p.item.flagged} label={headlineOf(p)} onToggle={() => flag(p.section, p.item.id)} />}
                        />
                      ))}
                    </Rows>
                  </section>
                )
              })
            })()}
          </div>
        )}
      </Column>
    </Content.Prose>
  )
}
