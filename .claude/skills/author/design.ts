// Pure rules of the author blueprint: a design document as sections, and how it differs from another version of it

export interface Section {
  /** Follows from the heading without its number, so a renumbered section keeps its key. */
  readonly key: string
  /** The heading without its hashes. */
  readonly heading: string
  /** The exact text of the section, heading line included. All of them joined give the document back. */
  readonly raw: string
  /** The text under the heading, without blank lines around it. */
  readonly body: string
  /** Changes whenever the section's text does. */
  readonly rev: string
}

export type Standing = "same" | "changed" | "new" | "unknown"

export interface Comparison {
  readonly standing: ReadonlyMap<string, Standing>
  /** The body each changed section had before. */
  readonly was: ReadonlyMap<string, string>
  readonly removed: readonly Section[]
}

const TOP = "top"

function slug(heading: string): string {
  return heading
    .replace(/^\d+(\.\d+)*\.?\s+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/** FNV-1a, as eight hex digits: enough to tell two texts of one section apart. */
function revOf(text: string): string {
  let hash = 0x811c9dc5

  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }

  return (hash >>> 0).toString(16).padStart(8, "0")
}

function headingLine(raw: string): string {
  const end = raw.indexOf("\n")
  const first = end === -1 ? raw : raw.slice(0, end + 1)

  return first.startsWith("#") ? first : ""
}

function section(raw: string, taken: Set<string>): Section {
  const head = headingLine(raw)
  const heading = head.replace(/^#+\s*/, "").trim()
  const wanted = head.startsWith("## ") ? slug(heading) || "section" : TOP
  let key = wanted

  for (let n = 2; taken.has(key); n += 1) {
    key = `${wanted}-${n}`
  }
  taken.add(key)

  return { key, heading: heading || "Top", raw, body: raw.slice(head.length).trim(), rev: revOf(raw) }
}

/** Cuts a Markdown document at its `## ` headings. What stands before the first one is the section `top`. */
export function parseSections(text: string): Section[] {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const raws: string[] = []
  let current = ""
  let fenced = false

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
    }
    if (!fenced && line.startsWith("## ") && current !== "") {
      raws.push(current)
      current = ""
    }
    current += line
  }
  if (current !== "") {
    raws.push(current)
  }

  const taken = new Set<string>()

  return raws.map((raw) => section(raw, taken))
}

/** The document with one section's body replaced, or null when it has no such section. */
export function replaceBody(text: string, key: string, body: string): string | null {
  const sections = parseSections(text)
  const at = sections.findIndex((s) => s.key === key)
  const found = sections[at]

  if (!found) {
    return null
  }
  const head = headingLine(found.raw)
  const last = at === sections.length - 1
  const next = `${head}${head ? "\n" : ""}${body.trim()}\n${last ? "" : "\n"}`

  return sections.map((s, i) => (i === at ? next : s.raw)).join("")
}

/** How each section stands against the base. Without a base, nothing is known. */
export function compare(now: readonly Section[], base: readonly Section[] | null): Comparison {
  const standing = new Map<string, Standing>()
  const was = new Map<string, string>()

  if (base === null) {
    for (const s of now) {
      standing.set(s.key, "unknown")
    }

    return { standing, was, removed: [] }
  }
  const before = new Map(base.map((s) => [s.key, s]))

  for (const s of now) {
    const old = before.get(s.key)

    if (!old) {
      standing.set(s.key, "new")
    } else if (old.body === s.body) {
      standing.set(s.key, "same")
    } else {
      standing.set(s.key, "changed")
      was.set(s.key, old.body)
    }
  }
  const kept = new Set(now.map((s) => s.key))

  return { standing, was, removed: base.filter((s) => !kept.has(s.key)) }
}
