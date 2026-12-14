// What the logo button and the members page say, as pure functions: how a member stands in a word and since when, what
// waits on the person, and the colour each face takes so that no two in a session share one.

export type State = "working" | "waiting" | "done" | "stopped"
/** A member as /members lists it. */
export type MemberRow = { at: string; name: string; model: string; state: State; on: string; note: string; since: number; unread: number }
/** A member as its desk at /members/NAME shows it: its row, its framing and its task. */
export type MemberDesk = MemberRow & { framing?: string; task?: string }
export type Said = { n: number; from: string; to: string; text: string; t: number }
export type Brief = { at: string; n: number; question: string; picked: string }
/** The members as /members gives them to the page. */
export type MembersView = { members: MemberRow[]; decisions: Brief[] }
export type Stance = { by: string; text: string }
export type Option = { k: number; label: string; gains: string[]; costs: string[]; exhibit: string; stances: Stance[] }
/** A decision as /members/decisions/N shows it. */
export type Decision = { at: string; n: number; question: string; blocks: string; recommend: number; picked: number; closed: boolean; t: number; options: Option[]; against: Stance[] }

export const ROOT = "root"
/** What the popover says while root works alone. */
export const NO_MEMBERS = "No members yet."
/** How many hues a session's faces are spread over: twelve, 30° apart, more where more members sit. */
const SLOTS = 12

/** How long ago, in a word: "just now", "4m", "1h 12m", "2d"; empty where the time is not known. */
export function ago(since: number, now: number): string {
  const s = Math.max(0, Math.round((now - since) / 1000))

  if (!since) return ""
  if (s < 60) return "just now"
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`

  return `${Math.floor(s / 86400)}d`
}

/** How a member stands, in a word: working, waiting on whom, done or stopped. */
export const stands = (member: Pick<MemberRow, "state" | "on">) => (member.state === "waiting" ? `waiting on ${member.on}` : member.state)

/** A popover row's line under the name: how it stands and since when, "waiting on root · 4m". */
export function standing(member: Pick<MemberRow, "state" | "on" | "since">, now: number): string {
  const when = ago(member.since, now)

  return when ? `${stands(member)} · ${when}` : stands(member)
}

/** The members besides root: who the popover lists, root first, where there are any. */
export const others = (members: readonly MemberRow[]) => members.filter((member) => member.name !== ROOT)

/** What waits on the person: the open decisions not yet picked. The logo counts them until each is picked. */
export const waitingOn = (decisions: readonly Pick<Brief, "picked">[]) => decisions.filter((it) => !it.picked).length

/** What the decisions row of the popover says. */
export const waitsLine = (n: number) => `${n} decision${n === 1 ? "" : "s"} wait${n === 1 ? "s" : ""} on you`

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

export type ExhibitKind = "svg" | "html"

/**
 * What an exhibit's frame may do. Never allow-same-origin: the frame is then an origin of its own, and its script reaches neither
 * the session nor the page around it. A drawing runs no script at all.
 */
export const EXHIBIT_SANDBOX: Record<ExhibitKind, string> = { html: "allow-scripts", svg: "" }

/** What an exhibit's page may load: nothing from anywhere. What the person sees is what was given, and opening it tells no one. */
export const EXHIBIT_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:"

const SEALED = `<meta http-equiv="Content-Security-Policy" content="${EXHIBIT_CSP}">`

/**
 * An exhibit as a page of its own, sealed first: a whole page as it is; a drawing or a piece of a page on the theme's ground,
 * cut to its frame while small. `palette` is the theme's colours as CSS variables.
 */
export const exhibitPage = (kind: ExhibitKind, body: string, small: boolean, palette: string) =>
  kind === "html" && /<html[\s>]/i.test(body)
    ? `<!doctype html>${SEALED}${body.replace(/^\s*<!doctype[^>]*>/i, "")}`
    : `<!doctype html><html style="${palette};scrollbar-color:var(--line) transparent"><head>${SEALED}</head><body style="margin:0;background:var(--bg);color:var(--fg);font:13px system-ui,sans-serif;${small ? "overflow:hidden;" : ""}${kind === "svg" ? "height:100vh;display:grid;place-items:center" : ""}">${kind === "svg" ? "<style>svg{width:100%;height:100vh;display:block}</style>" : ""}${body}</body></html>`

/**
 * The decisions the members page draws, by where each is read: those it drew since the person came to it, in their places, then
 * the ones raised since. One root closed meanwhile keeps its place, shut, so nothing below it moves under the pointer.
 */
export const keptDecisions = (drawn: readonly string[], open: readonly string[]): string[] => [...drawn, ...open.filter((at) => !drawn.includes(at))]
