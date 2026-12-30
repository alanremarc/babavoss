// Work that goes on by itself for a while: how far it is, why it failed, and the ways to stop it or to start it again.
import { RotateCcw, X } from "lucide-react"
import { Action } from "./action.tsx"
import type { ActionProps } from "./action.tsx"
import { Text } from "./layout.tsx"
import { Progress } from "./progress.tsx"

export interface JobItem {
  id: string
  /** What it does and to what, such as "Import intro". Leave it out where the job stands under its own object. */
  title?: string
  state: "waiting" | "running" | "done" | "failed" | "cancelled"
  /** What it does right now. */
  step?: string
  /** How much of it is done, between 0 and 1. Leave it out when nobody knows. */
  share?: number
  /** What came out of it, or why it failed. */
  result?: string
  /** The end of what its program said, for a failure that `result` does not explain. */
  lines?: readonly string[]
}

/**
 * Tells how each job is and lets the person stop it, start it again or take it off. One that went well is worth a line only
 * where its result does not show by itself, so leave the others out of `items`.
 */
export function Jobs({
  items,
  onStop,
  onAgain,
  confirm,
  onForget,
}: {
  items: readonly JobItem[]
  onStop: (id: string) => Promise<unknown>
  onAgain?: (id: string) => Promise<unknown>
  /** Asks before a job starts again, for one that costs money. */
  confirm?: (id: string) => ActionProps["confirm"]
  onForget: (id: string) => Promise<unknown>
}) {
  if (!items.length) return null
  return (
    <ul data-slot="jobs" className="grid min-w-0 gap-2.5">
      {items.map(({ id, title, state, step, share, result, lines = [] }) => {
        const going = state === "waiting" || state === "running"
        const said = going
          ? step || (state === "waiting" ? "Waits" : "Starting")
          : result || (state === "done" ? "Done" : "Stopped")
        return (
          <li key={id} role="status" className="flex min-w-0 items-start gap-2">
            <div className="grid min-w-0 flex-1 gap-0.5">
              {title && <Text strong>{title}</Text>}
              <Text tone={state === "failed" ? "danger" : "muted"} selectable>
                {said}
              </Text>
              {going && share !== undefined && (
                <div className="py-1">
                  <Progress label={title ?? said} value={share} />
                </div>
              )}
              {lines.map((line, i) => (
                <Text key={i} size="small" selectable>
                  {line}
                </Text>
              ))}
            </div>
            <div className="-mt-0.5 flex shrink-0">
              {going ? (
                <Action size="icon-sm" icon={X} hint="Stop" run={() => onStop(id)} />
              ) : (
                <>
                  {onAgain && state !== "done" && (
                    <Action
                      size="icon-sm"
                      icon={RotateCcw}
                      hint="Try again"
                      confirm={confirm?.(id)}
                      run={() => onAgain(id)}
                    />
                  )}
                  <Action size="icon-sm" icon={X} hint="Take it off the list" run={() => onForget(id)} />
                </>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
