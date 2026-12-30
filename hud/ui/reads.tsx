// What the reads of a place are at: the wait, the failure and the button that reads again.
import { cn } from "./cn.ts"
import { Refresh } from "./collection.tsx"

/** What `useResource` returns, as far as a layout shows it. */
export interface Read {
  data?: unknown
  error?: string
  busy: boolean
  waiting: boolean
  refresh: () => void
}

const listed = (reads?: Read | readonly Read[]) => (reads ? ([reads].flat() as readonly Read[]) : [])
/** Says what the reads are at, when there is something to say. */
export function ReadNotes({
  reads,
  shown = false,
  className,
}: {
  reads?: Read | readonly Read[]
  /** Whether something is there already. Then only a failure is said, and nothing moves. */
  shown?: boolean
  className?: string
}) {
  const all = listed(reads)
  // Two reads that fail for one reason say it once.
  const errors = [...new Set(all.map((r) => r.error).filter(Boolean))]
  return (
    <>
      {errors.map((error) => (
        <p key={error} role="alert" className={cn("text-base text-destructive", className)}>
          {error}
        </p>
      ))}
      {!shown && all.some((r) => r.waiting) && all.every((r) => r.data === undefined) && (
        <p role="status" className={cn("text-base text-muted-foreground", className)}>
          Reading…
        </p>
      )}
    </>
  )
}
/** The button that reads everything of a place again. */
export function ReadAgain({ reads }: { reads?: Read | readonly Read[] }) {
  const all = listed(reads)
  if (!all.length) return null
  return <Refresh busy={all.some((r) => r.busy)} onClick={() => all.forEach((r) => !r.busy && r.refresh())} />
}
