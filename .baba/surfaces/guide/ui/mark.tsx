// The mark's specimens: the Eyes button in each standing, at the rail's size and enlarged so its motion can be judged,
// side by side and live; and its moves, one at a time or one after another as while the agent works.
import { useState, type ComponentType } from "react"
import { Logo } from "../../../../framework/shell/ui/mark.tsx"
import { MOVES } from "../../../../framework/shell/ui/gaze.ts"
import { standingOf, type Standing } from "../../../../framework/shell/ui/turn.ts"
import { WorkbenchSegments } from "babavoss/kit/index.ts"
import type { EntryOf } from "../src/catalogue.ts"
import { State, States } from "./frame.tsx"
import { sphere } from "./sphere.tsx"

/** Each standing of the mark. */
const STANDINGS: { label: string; standing: Standing; animate?: false; lost?: string }[] = [
  { label: "still", standing: standingOf({}) },
  { label: "working", standing: standingOf({ "/queue": { owner: "agent", since: 0, edits: 2 } }) },
  { label: "working, animation off", standing: standingOf({ "/queue": { owner: "agent", since: 0, edits: 2 } }), animate: false },
  { label: "reclaimed", standing: standingOf({ "/queue": { owner: "person", reclaimed: true, reclaimedAt: 0 } }) },
  { label: "lost: reconnecting", standing: standingOf(undefined), lost: "Reconnecting" },
]
/** How much bigger the enlarged mark is than the strip's. */
const LARGE = 5

type Shown = { standing: Standing; animate?: boolean; lost?: string; zoom?: number }

function Tab({ standing, animate = true, lost, zoom = 1 }: Shown) {
  return (
    <div className="grid place-items-center rounded-md bg-sidebar p-1" style={{ zoom }}>
      <span
        title={lost ?? standing.said}
        className="grid size-7 place-items-center rounded-full text-foreground [--mark-diameter:--spacing(7)]"
      >
        <Logo standing={standing} animate={animate} lost={!!lost} />
      </span>
    </div>
  )
}

function States_() {
  return (
    <div className="flex flex-col gap-3">
      <States min={120}>
        {STANDINGS.map((s) => (
          <State key={s.label} label={s.label} className="justify-center">
            <Tab {...s} />
          </State>
        ))}
      </States>
      <States min={180}>
        {STANDINGS.map((s) => (
          <State key={s.label} label={`${s.label}, ×${LARGE}`} className="justify-center p-4">
            <Tab {...s} zoom={LARGE} />
          </State>
        ))}
      </States>
    </div>
  )
}

function Moves() {
  const [move, setMove] = useState("any")
  const working = standingOf({ "/queue": { owner: "agent", since: 0, edits: 1 } })
  const shown = MOVES.find((m) => m.name === move)
  const only = shown ? { move: shown.name } : {}

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <WorkbenchSegments label="Move" options={[{ id: "any", label: "any" }, ...MOVES.map((m) => ({ id: m.name, label: m.name }))]} value={move} set={setMove} />
        <span className="text-meta text-muted-foreground tabular-nums">
          {shown
            ? `${shown.through.length} pose${shown.through.length > 1 ? "s" : ""} · turn ${shown.turn.join("–")}ms · rest ${shown.rest.join("–")}ms`
            : "one move after another, never the same twice, as while the agent works"}
        </span>
      </div>
      <States min={180}>
        <State label="strip" className="justify-center">
          <span className="grid size-7 place-items-center rounded-full bg-sidebar">
            <Logo key={move} standing={working} {...only} />
          </span>
        </State>
        <State label={`×${LARGE * 2}`} wide className="justify-center p-6">
          <span className="grid place-items-center" style={{ zoom: LARGE * 2 }}>
            <Logo key={move} standing={working} {...only} />
          </span>
        </State>
      </States>
    </div>
  )
}

export const mark: Record<EntryOf<"mark">, ComponentType> = { states: States_, moves: Moves, sphere }
