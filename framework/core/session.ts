// The harness conversation: one identity for state, runtime, page, directory and present, plus deterministic
// Northern-style agent naming so each owning session is human-identifiable in both the browser and agent chat.
export type Session = { harness: string; id: string; cwd: string }

/** The session's agent actor; agents sharing a session act in its name. */
export const agentActor = (session: Pick<Session, "id">): string => `agent:${session.id}`
export const isPerson = (actor: string): boolean => actor === "person"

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

/** Deterministic two-word Northern name for a session id (e.g. `"Katla Frostveil"`), shared between CLI and browser. */
export function agentNameOf(sessionId: string): string {
  const key = sessionId.trim() || "session"
  const first = GIVEN[hash32(key, 2166136261) % GIVEN.length]!
  const second = EPITHET[hash32(`${key}:north`, 374761393) % EPITHET.length]!

  return `${first} ${second}`
}
