// A member's face, drawn from a name alone: five rows of three cells, mirrored, on a ground of its own hue. The session's
// faces take their hues from one palette, so no two share a colour, root included: the shell keeps it, and hands it to each
// surface's page over the bridge, so a name draws the same face on the rail and inside any surface. A face drawn outside a
// session takes its own hue.
import { createContext, useContext } from "react"
import { cn } from "../kit/cn.ts"

/** How a member stands, as its face's corner dot shows it. */
export type Standing = "working" | "waiting" | "done" | "stopped"

/** How many hues a session's faces are spread over: twelve, 30° apart, more where more members sit. */
const SLOTS = 12

/** A number from a name, the same wherever it is drawn. */
export function seed(name: string): number {
  let h = 2166136261

  for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)

  return h >>> 0
}

/** The hue a name takes alone, where nothing else is drawn beside it. */
export const hueOf = (name: string) => seed(`${name}/hue`) % 360

/**
 * The hue of each face in a session, so that no two share a colour. Hues stand on slots evenly spread round the wheel; each
 * name, in the order given (root first, then as enlisted), takes the slot nearest its own hue, or the next free one. Those
 * enlisted earlier keep their colour when another joins.
 */
export function hues(names: readonly string[]): Map<string, number> {
  const slots = SLOTS * Math.max(1, Math.ceil(names.length / SLOTS))
  const step = 360 / slots
  const taken = new Set<number>()
  const out = new Map<string, number>()

  for (const name of names) {
    if (out.has(name)) continue

    const wanted = Math.round(hueOf(name) / step) % slots
    let slot = wanted

    while (taken.has(slot)) slot = (slot + 1) % slots
    taken.add(slot)
    out.set(name, slot * step)
  }

  return out
}

/** The hue of each face in the session, from `hues`: the shell provides it, and a surface's page is given it over the bridge. */
export const Faces = createContext<ReadonlyMap<string, number>>(new Map())

/** The hue a face is drawn in here: the session's, or its own outside one. */
export const useHue = (name: string) => useContext(Faces).get(name) ?? hueOf(name)

const DOT: Record<Standing, string> = { working: "bg-success", waiting: "bg-warning", done: "bg-muted-foreground/50", stopped: "bg-destructive" }

/** A face, sized in px; how the member stands shows as a dot on its corner where `state` is given. */
export function Face({ name, size, state, className }: { name: string; size: number; state?: Standing; className?: string }) {
  const bits = seed(name)
  const hue = useHue(name)

  return (
    <span data-face={name} data-hue={hue} className={cn("relative inline-block shrink-0 align-middle", className)} style={{ width: size, height: size }}>
      <svg viewBox="-1 -1 7 7" width={size} height={size} className="block rounded-[30%]" style={{ background: `oklch(0.34 0.07 ${hue})` }} shapeRendering="crispEdges" aria-hidden>
        {Array.from({ length: 15 }, (_, i) =>
          (bits >>> i) & 1
            ? [...new Set([i % 3, 4 - (i % 3)])].map((x) => <rect key={`${i}-${x}`} x={x} y={Math.floor(i / 3)} width={1.02} height={1.02} fill={`oklch(0.82 0.13 ${hue})`} />)
            : null
        )}
      </svg>
      {state && (
        <span
          aria-hidden
          className={cn("absolute -right-0.5 -bottom-0.5 rounded-full ring-2 ring-popover", size > 24 ? "size-2.5" : "size-2", DOT[state], state === "working" && "motion-safe:animate-pulse")}
        />
      )}
    </span>
  )
}
