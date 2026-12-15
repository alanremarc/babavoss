// The three quiet marks a row of the tree can carry, and how a kept piece stands. Changed: a letter for a file (its
// status), a dot for a directory with changes below; kept: a filled dot; planned: a ring. Each says the rest on hover,
// and none competes with the name it stands beside.
import { cn } from "babavoss/kit"
import type { Changed, Status } from "./types.ts"

const LETTER: Record<NonNullable<Changed["status"]>, { letter: string; tone: string }> = {
  added: { letter: "A", tone: "text-success" },
  modified: { letter: "M", tone: "text-warning" },
  deleted: { letter: "D", tone: "text-destructive" },
  renamed: { letter: "R", tone: "text-info" },
}

const lines = (changed: Changed) => `+${changed.plus} −${changed.minus}`

/** A row's marks, right-aligned in a fixed order so a column of them reads down the tree. */
export function Marks({ changed, kept, planned }: { changed?: Changed; kept?: number; planned?: boolean }) {
  if (!changed && !kept && !planned) return null

  const look = changed?.status && LETTER[changed.status]

  return (
    <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 pl-1.5">
      {planned && <span title="A stroke plans to touch this" aria-label="planned" className="size-1.5 rounded-full border border-muted-foreground/70" />}
      {kept ? <span title={`${kept} kept piece${kept === 1 ? "" : "s"} at or under this`} aria-label="kept" className="size-1.5 rounded-full bg-primary" /> : null}
      {changed &&
        (look ? (
          <span title={`${changed.status} ${lines(changed)}`} className={cn("w-2 text-center font-mono text-badge font-semibold", look.tone)}>
            {look.letter}
          </span>
        ) : (
          <span title={`${changed.files} changed file${changed.files === 1 ? "" : "s"} ${lines(changed)}`} aria-label="changed below" className="flex w-2 justify-center">
            <span className="size-1 rounded-full bg-warning" />
          </span>
        ))}
    </span>
  )
}

const STANDS: Record<Status, string> = { holds: "text-muted-foreground", moved: "text-info", changed: "text-warning", gone: "text-destructive" }

/** How a kept piece stands now, as one word, coloured only where it no longer holds. */
export const Stands = ({ status, now }: { status: Status; now?: string }) => (
  <span className={cn("shrink-0 font-mono text-meta", STANDS[status])}>{status === "moved" && now ? `moved to ${now}` : status}</span>
)

/** A stroke's state as a small glyph: a ring while planned, half filled while doing, a tick once done, a dash once dropped. */
export function StateGlyph({ state }: { state: "planned" | "doing" | "done" | "dropped" }) {
  const tone = state === "done" ? "text-success" : state === "doing" ? "text-warning" : "text-muted-foreground/70"

  return (
    <svg viewBox="0 0 14 14" aria-label={state} role="img" className={cn("size-3.5 shrink-0", tone)}>
      {state === "done" ? (
        <>
          <circle cx="7" cy="7" r="6" fill="currentColor" />
          <path d="M4.2 7.2l1.9 1.9 3.7-4" fill="none" stroke="var(--background)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <circle cx="7" cy="7" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
          {state === "doing" && <path d="M7 1.75a5.25 5.25 0 0 1 0 10.5z" fill="currentColor" />}
          {state === "dropped" && <path d="M4.5 7h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
        </>
      )}
    </svg>
  )
}
