// The harness conversation: one identity for state, runtime, page, directory and present, plus the Northern names a
// session is offered, so each is told apart by a person in the browser, in its address and in the agent's chat.
export type Session = { harness: string; id: string; cwd: string }

/** The front door's own paths below its address: what begins so is never a session's name (host/runtime/front.ts). */
export const FRONT_ROUTE = "/_front"
/**
 * Where the front door gives a page it sends the key of its port, and asks for a proof over a nonce: HMAC-SHA256 of the
 * nonce with that key, in hex. A page reloads only into an address that proves it is the door's (ui/client.ts).
 */
export const PROOF_META = "babavoss:proof"
export const PROOF_PATH = `${FRONT_ROUTE}/proof`

/** Shared actor identity constants and helpers. */
export const PERSON = "person"
/** Any agent, as a surface is told of it: a surface is handed `person` or `agent`, never who the agent is. */
export const AGENT = "agent"
export const ROOT = "root"

/** The session's agent actor; CLI commands act in its name. */
export const agentActor = (session: Pick<Session, "id">): string => `agent:${session.id}`
export const isPerson = (actor: string): boolean => actor === PERSON
/** The caller's short name: `"person"` or `"root"`. */
export const who = (actor: string): string => (actor === PERSON ? PERSON : ROOT)

const GIVEN = [
  "Katla", "Torin", "Freya", "Soren", "Astrid", "Bram", "Viggo", "Signe",
  "Ragna", "Halvor", "Runa", "Eirik", "Ingrid", "Leif", "Bryn", "Stellan",
  "Solveig", "Maren", "Tove", "Ulrik", "Alva", "Bjorn", "Dagny", "Gunnar",
  "Hilda", "Ivar", "Jorunn", "Kael", "Linnea", "Magnus", "Nanna", "Odin",
  "Ragnhild", "Sigurd", "Thora", "Valen", "Ylva", "Ansel", "Edda", "Frey",
  "Hakon", "Kari", "Orin", "Siv", "Tormund", "Valk", "Wren", "Yngve",
] as const

const EPITHET = [
  "Frostveil", "Ashborn", "Stoneward", "Ironwood", "Stormhold", "Wolfsbane", "Snowdrift", "Oakhaven",
  "Skald", "Redmane", "Coldbrook", "Grimshaw", "Fjordborn", "Hearthfire", "Rimewatch", "Thorncrest",
  "Blackpine", "Cragborn", "Deepwater", "Eldergrove", "Flintlock", "Galewind", "Highmark", "Icebound",
  "Jarn", "Keelbreak", "Larkspur", "Mistwalker", "Northstar", "Oathkeeper", "Pineridge", "Quickstep",
  "Ravensong", "Saltwind", "Timberfall", "Underhill", "Valesong", "Whitecrest", "Winterborn", "Amberfall",
  "Birchwood", "Cairn", "Duskwatch", "Emberhold", "Fernhollow", "Gritstone", "Hawkwind", "Runestone",
] as const

function hash32(input: string, seed: number): number {
  let h = seed >>> 0

  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }

  return h >>> 0
}

const northern = (key: string): [string, string] => [
  GIVEN[hash32(key, 2166136261) % GIVEN.length]!,
  EPITHET[hash32(`${key}:north`, 374761393) % EPITHET.length]!,
]

/** Deterministic two-word Northern name for a session id (e.g. `"Katla Frostveil"`): the first a session is offered. */
export function agentNameOf(sessionId: string): string {
  return northern(sessionId.trim() || "session").join(" ")
}

/**
 * The `attempt`-th name a session is offered, as it stands in an address (e.g. `katla-frostveil`): the first is
 * `agentNameOf`'s, each later one another Northern name, for where an earlier one is another session's (state/names.ts).
 */
export function offeredName(sessionId: string, attempt = 0): string {
  const key = sessionId.trim() || "session"

  return northern(attempt ? `${key}#${attempt}` : key).join("-").toLowerCase()
}

/** A session's name as it is said: `katla-frostveil` is `Katla Frostveil`. */
export const saidName = (name: string): string =>
  name
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ")
