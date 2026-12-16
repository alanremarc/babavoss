// What the page says when it lost the runtime, and what stands over a tab's content without moving it, the shell's alerts. The page is served whole, so a normal load says nothing of connecting; only a stream that was up and is lost
// for more than a moment says so, or one that never came up after a while. A runtime that went to sleep says so as it goes,
// and the page says it at once: the agent wakes it, or the person, at the front door, by loading the page again; the page
// by itself never does, and finds it again once it is back.
import { useEffect, useState, type ReactNode } from "react"
import { CircleAlertIcon, LocateFixedIcon, XIcon } from "lucide-react"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../../../../ui/kit/components/alert"
import { Button } from "../../../../ui/kit/components/button"

/**
 * The page's stream: not yet up since the page loaded, up, lost after it was, ended by its runtime going to sleep, or lost
 * while its address answers as something other than the front door.
 */
export type Connected = "connecting" | "up" | "lost" | "asleep" | "held"

/** How long a lost stream goes unsaid, as a runtime that starts again comes back within it. */
export const LOST_MS = 700
/** How long a page waits for its first stream before it says it is connecting. */
export const CONNECTING_MS = 4000
/** How long a page goes without its session before it offers the way to where the session is now. */
export const AWAY_MS = 15_000

/**
 * What the page says of its stream after `ms` in a state: nothing while it is up, or too soon to tell. `front`: the page is
 * at the front door, where the person wakes a sleeping session by loading its page again.
 */
export function said(state: Connected, ms: number, front = false): string | undefined {
  if (state === "asleep" && front) return "Asleep; wake it here, or the agent does when it next works with it"
  if (state === "asleep") return "Asleep; it wakes when the agent next works with it"
  if (state === "held") return "This page's address is held by another program; the page waits for its session"
  if (state === "lost" && ms >= LOST_MS) return "Reconnecting"
  if (state === "connecting" && ms >= CONNECTING_MS) return "Connecting"

  return undefined
}

/** What the page says of its stream now, once it has been in a state long enough to say it; nothing otherwise. */
export function useSaid(state: Connected, front = false): string | undefined {
  const [shown, setShown] = useState<string>()

  useEffect(() => {
    setShown(undefined)
    if (state === "up") return

    const timer = setTimeout(() => setShown(said(state, Infinity, front)), state === "asleep" || state === "held" ? 0 : state === "lost" ? LOST_MS : CONNECTING_MS)

    return () => clearTimeout(timer)
  }, [state, front])

  return shown
}

/**
 * Whether the page has gone without its session for AWAY_MS: its stream lost, or its address held by another. A session
 * whose port another held is at a new one, which its old address at the list's port finds.
 */
export function useAway(state: Connected): boolean {
  const [away, setAway] = useState(false)

  useEffect(() => {
    setAway(false)
    if (state !== "lost" && state !== "held") return

    const timer = setTimeout(() => setAway(true), AWAY_MS)

    return () => clearTimeout(timer)
  }, [state])

  return away
}

/** Over the top of the content, centred: what comes and goes here never shifts what is under it. */
export function Overlay({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col items-center gap-2 p-2 *:pointer-events-auto *:max-w-xl">{children}</div>
  )
}

/** A runtime connection or health status banner shown over content when relevant; `act`: the one thing to do about it. */
export function StatusAlert({ text, dismiss, act }: { text: string; dismiss?: () => void; act?: { label: string; run: () => void } }) {
  return (
    <Alert className={act ? "flex w-auto items-center gap-1.5 shadow-md has-data-[slot=alert-action]:pr-1.5" : "w-auto shadow-md"}>
      <CircleAlertIcon />
      <AlertTitle className={act ? "min-w-0 flex-1 py-0.5" : undefined}>{text}</AlertTitle>
      {act && (
        <AlertAction className="static flex shrink-0">
          <Button size="sm" onClick={act.run}>
            {act.label}
          </Button>
        </AlertAction>
      )}
      {dismiss && (
        <AlertAction>
          <Button variant="ghost" size="icon" aria-label="Dismiss" onClick={dismiss}>
            <XIcon />
          </Button>
        </AlertAction>
      )}
    </Alert>
  )
}

/** An action the shell called that was refused, with why, until it is dismissed. */
export function RefusedAlert({ reason, dismiss }: { reason: string; dismiss: () => void }) {
  return (
    <Alert variant="destructive" className="w-auto shadow-md">
      <CircleAlertIcon />
      <AlertTitle>Refused</AlertTitle>
      <AlertDescription>{reason}</AlertDescription>
      <AlertAction>
        <Button variant="ghost" size="icon" aria-label="Dismiss" onClick={dismiss}>
          <XIcon />
        </Button>
      </AlertAction>
    </Alert>
  )
}

/**
 * A place the agent points to while the person is busy: the tab by its label, the route within it, and the way there. The
 * buttons stand in the line's flow, after the words, so a long route wraps beside them and never runs under them.
 */
export function PointedAlert({ label, route, go, dismiss }: { label: string; route: string; go: () => void; dismiss: () => void }) {
  return (
    <Alert className="flex w-auto items-start gap-1.5 shadow-md has-data-[slot=alert-action]:pr-1.5 *:[svg]:mt-1">
      <LocateFixedIcon />
      <AlertTitle className="min-w-0 flex-1 py-0.5">
        The agent points to {label}
        {route !== "/" && <span className="font-mono break-all text-muted-foreground"> {route}</span>}
      </AlertTitle>
      <AlertAction className="static flex shrink-0 gap-1">
        <Button size="sm" onClick={go}>
          Go there
        </Button>
        <Button variant="ghost" size="icon" aria-label="Dismiss" onClick={dismiss}>
          <XIcon />
        </Button>
      </AlertAction>
    </Alert>
  )
}
