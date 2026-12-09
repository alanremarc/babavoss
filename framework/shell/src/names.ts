// Strong Northern / saga character names for newly created surfaces, continuing the Baba Voss vibe.
// Pure module (no Node imports) so both the shell UI and server scaffolding share the exact same roster.

export const NORTHERN_NAMES = [
  "torvald",
  "astrid",
  "ragnar",
  "freydis",
  "halvard",
  "sigrun",
  "bjorn",
  "ylva",
  "soren",
  "ingrid",
  "leif",
  "thyra",
  "ivar",
  "solveig",
  "hakan",
  "runa",
  "magnus",
  "dagny",
  "erik",
  "helga",
  "stian",
  "vilda",
  "kaldor",
  "britta",
  "viggo",
  "alvar",
  "katla",
  "orvar",
  "signe",
  "fenrik",
  "torsten",
  "skadi",
] as const

/** Picks an unused Northern character name; appends `-2`, `-3`, … only if the entire roster is already taken. */
export function pickNorthernName(taken: Iterable<string> = [], random: () => number = Math.random): string {
  const used = new Set(taken)
  const free = NORTHERN_NAMES.filter((n) => !used.has(n))

  if (free.length) return free[Math.floor(random() * free.length) % free.length]!

  const base = NORTHERN_NAMES[Math.floor(random() * NORTHERN_NAMES.length) % NORTHERN_NAMES.length]!

  for (let i = 2; ; i++) {
    const candidate = `${base}-${i}`

    if (!used.has(candidate)) return candidate
  }
}
