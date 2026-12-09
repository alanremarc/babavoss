// How long a runtime stays up for what woke it. Each request is classified once where it enters the door, and each
// signal has a strength: weak (opened), strong (agent command or person action, including proxied surface calls),
// none (passive reads/assets), or client (short grace when a UI SSE stream disconnects so page reloads never sleep it).
// While any UI SSE stream is connected, the runtime stays awake regardless of tab visibility; once all streams close,
// the furthest deadline passes, and nothing runs, it sleeps (runtime.ts).
/** How long a signal keeps the runtime up from now. */
export type Strength = "weak" | "strong" | "none"

/** What each request is, and its strength. */
export const SIGNALS = {
  /** The shell opened in the session (`GET /?open`). */
  opened: "weak",
  /** The agent's command: a read, a call, wait, restart, or program call. */
  agent: "strong",
  /** An action the person takes on the page, including proxied surface and settings mutations. */
  person: "strong",
  /** Passive reads, assets, HTML loads, stream opens, and probes. */
  watching: "none",
} as const satisfies Record<string, Strength>
export type Signal = keyof typeof SIGNALS | "client"

/** How long each strength keeps the runtime up. */
export const STRENGTHS: Record<Exclude<Strength, "none">, number> = { weak: 5 * 60_000, strong: 30 * 60_000 }
/** Grace period after a UI SSE stream disconnects so page reloads and brief reconnects never sleep the runtime. */
export const CLIENT_GRACE_MS = 90_000

/**
 * The strengths, where BABAVOSS_WAKE_MS sets some for specs and for trying it out: `weak=2000,strong=20000`, in ms.
 */
export function strengthsOf(env: NodeJS.ProcessEnv = process.env): Record<Exclude<Strength, "none">, number> {
  const set = { ...STRENGTHS }

  for (const pair of (env.BABAVOSS_WAKE_MS ?? "").split(",")) {
    const [key, value] = pair.split("=").map((part) => part.trim())
    const ms = Number(value)

    if ((key === "weak" || key === "strong") && value && Number.isFinite(ms) && ms >= 0) set[key] = ms
  }

  return set
}

/** What the door reads of a request to classify it. */
export type Request = { method: string; path: string; open: boolean; plain: boolean; stream: boolean; html: boolean; probe: boolean; agent: boolean }

/** The signal a request is. */
export function signalOf(r: Request): Signal {
  if (r.probe) return "watching"
  if (r.plain) return r.method === "GET" && r.path === "/" && r.open ? "opened" : "agent"
  if (r.html || r.stream) return "watching"
  if (r.agent) return "agent"
  if ((r.method === "POST" || r.method === "PATCH") && r.path !== "/_/close" && r.path !== "/_/visible") return "person"

  return "watching"
}

/** The deadline a runtime keeps: the furthest one its signals gave. */
export function wakeful(strengths: Record<Exclude<Strength, "none">, number>, from: number) {
  let until = from + strengths.weak
  let clientUntil = 0
  let last: { signal: Exclude<Signal, "watching" | "client"> | "startup"; at: number } = { signal: "startup", at: from }

  return {
    get until() {
      return Math.max(until, clientUntil)
    },
    get state() {
      return { until, clientUntil, last }
    },
    /** A signal at `now`: extend its deadline. */
    signal(signal: Signal, now: number) {
      if (signal === "watching") return
      if (signal === "client") {
        clientUntil = Math.max(clientUntil, now + CLIENT_GRACE_MS)

        return
      }
      last = { signal, at: now }
      until = Math.max(until, now + strengths[SIGNALS[signal]])
    },
    /** The time and its cause as the runtime before this one left them. */
    carry(state: { until: number; clientUntil?: number; visibleUntil?: number; last?: typeof last }) {
      until = state.until
      clientUntil = state.clientUntil ?? state.visibleUntil ?? 0
      last = state.last ?? last
    },
  }
}
