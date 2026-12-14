// A face drawn from a name alone: five rows of three cells, mirrored, on a ground of its own hue. The session's faces
// take their hues from one palette, so no two share a colour, root included; a face drawn outside one takes its own.
import { createContext, useContext } from "react"
import { cn } from "../../kit/cn.ts"
import { hueOf, seed, type State } from "./members.ts"

/** The hue of each face in the session, from `hues`. */
export const Faces = createContext<ReadonlyMap<string, number>>(new Map())

const DOT: Record<State, string> = { working: "bg-success", waiting: "bg-warning", done: "bg-muted-foreground/50", stopped: "bg-destructive" }

/** A face, sized in px; how the member stands shows as a dot on its corner where `state` is given. */
export function Face({ name, size, state, className }: { name: string; size: number; state?: State; className?: string }) {
  const bits = seed(name)
  const hue = useContext(Faces).get(name) ?? hueOf(name)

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
