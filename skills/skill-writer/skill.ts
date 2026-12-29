// How the files of a skill hang together, and what keeps them from working: pure functions over paths and texts

import { ROOT_FILE } from "./facts.ts"
import type { Check, FileFact } from "./facts.ts"
import { parseDoc, setsStance } from "./grammar.ts"
import type { Block, Doc } from "./grammar.ts"

const MAX_ROOT_LINES = 90
const MAX_CUES = 10
const MAX_ATTENDS = 5
/** More plain lines than this in a structured file belong in a freeform one. */
const MAX_PLAIN_LINES = 20

const PRAISE =
  /\b(best practices?|clean code|high[- ]quality|production[- ]ready|robust|scalable|seamless|world[- ]class|elegant)\b/i
/** A heading that names a kind of line says nothing about when its lines apply. */
const BUCKET =
  /^(?:the\s+)?(?:salience|cues?|signals?|attend|mute|leaps?|taste|axes|boundar(?:y|ies)|rules?|guidelines?|notes?|principles?|heuristics?|overview|introduction)(?:\s*(?:&|and|,|\/)\s*(?:salience|cues?|signals?|attend|mute|leaps?|taste|axes|boundar(?:y|ies)|rules?|guidelines?|notes?|principles?|heuristics?))*$/i

export const isMarkdown = (path: string): boolean => /\.md$/i.test(path)

/** Where a link in a file leads, relative to the skill's folder. Null when it leaves the folder. */
export function resolveLink(file: string, target: string): string | null {
  const parts = file.split("/").slice(0, -1)

  for (const part of decodeURI(target).split("/")) {
    if (part === "..") {
      if (parts.length === 0) {
        return null
      }
      parts.pop()
    } else if (part && part !== ".") {
      parts.push(part)
    }
  }

  return parts.join("/")
}

export interface SkillMap {
  readonly docs: ReadonlyMap<string, Doc>
  readonly files: readonly FileFact[]
  readonly checks: readonly Check[]
  /** Files that a link names and `paths` does not. */
  readonly unknown: readonly string[]
}

/** `paths` are the files of the skill, and `texts` holds at least the Markdown ones. */
export function mapSkill(name: string, paths: readonly string[], texts: ReadonlyMap<string, string>): SkillMap {
  const docs = new Map(
    paths.flatMap((path) => (isMarkdown(path) && texts.has(path) ? [[path, parseDoc(texts.get(path)!)] as const] : []))
  )
  const isStructured = (path: string): boolean => path === ROOT_FILE || (docs.has(path) && setsStance(docs.get(path)!))
  const known = new Set(paths)
  const from = new Map<string, FileFact["from"][number][]>()
  const checks: Check[] = []
  const unknown = new Set<string>()

  for (const [file, doc] of docs) {
    for (const { target, line } of doc.links) {
      const path = resolveLink(file, target)

      if (path === null) {
        checks.push({ file, line, text: `${target} leaves the skill's folder, so an installed copy does not have it` })
      } else if (path && !known.has(path) && !paths.some((one) => one.startsWith(`${path}/`))) {
        unknown.add(path)
        checks.push({ file, line, text: `${path} is not there` })
      }
    }
  }

  // Only what an agent can get to counts, so the walk starts at SKILL.md and goes on through structured files alone.
  const queue = docs.has(ROOT_FILE) ? [ROOT_FILE] : []

  for (let file = queue.shift(); file; file = queue.shift()) {
    for (const lead of leadsIn(docs.get(file)!, texts.get(file)!, file, known)) {
      if (lead.path === ROOT_FILE || lead.path === file) {
        continue
      }
      const seen = from.get(lead.path)

      if (!seen) {
        from.set(lead.path, [])
        if (isStructured(lead.path)) {
          queue.push(lead.path)
        }
      }
      from.get(lead.path)!.push({ file, line: lead.line, when: lead.when })
    }
  }

  for (const [file, doc] of docs) {
    checks.push(...(isStructured(file) ? checkStructured(file, doc) : []))
  }
  const root = docs.get(ROOT_FILE)

  if (root && !root.meta) {
    checks.push({
      file: ROOT_FILE,
      line: 1,
      text: "it has no name and description at the top, so no agent can find the skill",
    })
  } else if (root?.meta) {
    if (root.meta.name !== name) {
      checks.push({ file: ROOT_FILE, line: 1, text: `its name is "${root.meta.name}", and its folder is ${name}` })
    }
    if (!root.meta.description) {
      checks.push({ file: ROOT_FILE, line: 1, text: "it has no description, so no agent knows when to load it" })
    }
  }

  const files = paths.map((path): FileFact => ({
    path,
    shape: isStructured(path) ? "structured" : "freeform",
    from: from.get(path) ?? [],
    ...(docs.has(path) ? { lines: docs.get(path)!.lines } : {}),
  }))

  for (const file of root ? files : []) {
    if (file.path !== ROOT_FILE && file.from.length === 0) {
      checks.push({ file: file.path, text: "no structured line leads to it: say when to open it, or delete it" })
    }
  }

  const order = new Map(paths.map((path, i) => [path, i]))

  return {
    docs,
    files,
    checks: checks.sort((a, b) => order.get(a.file)! - order.get(b.file)! || (a.line ?? 0) - (b.line ?? 0)),
    unknown: [...unknown],
  }
}

/** What a structured file leads to: by an Open line, by any other link, or by a path in backticks. */
function leadsIn(
  doc: Doc,
  text: string,
  file: string,
  known: ReadonlySet<string>
): { path: string; line: number; when: string }[] {
  const opens = new Map(
    doc.blocks.flatMap((block) => (block.kind === "open" ? [[block.line, block.when] as const] : []))
  )
  const leads = new Map<string, { path: string; line: number; when: string }>()
  const add = (path: string | null, line: number) => {
    if (path && known.has(path) && !leads.get(path)?.when) {
      leads.set(path, { path, line, when: opens.get(line) ?? "" })
    }
  }

  for (const { target, line } of doc.links) {
    const path = resolveLink(file, target)
    add(path, line)
    // A link to a folder leads to every file in it.
    if (path && target.endsWith("/")) {
      for (const one of known) {
        if (one.startsWith(`${path}/`)) {
          add(one, line)
        }
      }
    }
  }
  text.split("\n").forEach((one, i) => {
    for (const path of known) {
      if (
        path !== file &&
        new RegExp(`(?<![\\w./-])(?:\\./)?${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w/-])`).test(one)
      ) {
        add(path, i + 1)
      }
    }
  })

  return [...leads.values()]
}

const isCue = (block: Block): boolean =>
  block.kind === "attend" || block.kind === "mute" || block.kind === "leap" || block.kind === "taste"

const wordsOf = (block: Block): string =>
  (block.kind === "taste"
    ? [block.winner]
    : Object.entries(block).flatMap(([key, value]) =>
        key !== "kind" && key !== "from" && typeof value === "string" ? [value] : []
      )
  )
    .join(" ")
    .replace(/`[^`]*`|"[^"]*"|“[^”]*”/g, "")

function checkStructured(file: string, doc: Doc): Check[] {
  const checks: Check[] = []
  const say = (text: string, line?: number) => checks.push({ file, ...(line ? { line } : {}), text })
  const of = (kind: Block["kind"]) => doc.blocks.filter((block) => block.kind === kind)
  const framings = of("framing")
  const cues = doc.blocks.filter(isCue)
  const plain = doc.blocks.reduce((sum, block) => sum + (block.kind === "text" ? block.end - block.line + 1 : 0), 0)

  if (file === ROOT_FILE && !setsStance(doc)) {
    say("it does not begin with a stance: > **Role:** who the reader is here, and what it leans to")
  }
  if (framings.length > 1) {
    say("it sets a second stance: give each its own file", framings[1]!.line)
  }
  if (file === ROOT_FILE && doc.lines > MAX_ROOT_LINES) {
    say(`it has ${doc.lines} lines, and every use of the skill reads them all: keep it within ${MAX_ROOT_LINES}`)
  }
  if (cues.length > MAX_CUES) {
    say(
      `${cues.length} lines ask for attention at once: keep ${MAX_CUES}, and move a separate situation to its own file`
    )
  }
  if (of("attend").length > MAX_ATTENDS) {
    say(`${of("attend").length} Attend lines: keep ${MAX_ATTENDS}`)
  }
  if (cues.length > 0 && of("mute").length === 0 && of("leap").length === 0) {
    say("no line stops a habit: add a Mute or a Leap for what an agent does wrong unasked")
  }
  if (plain > MAX_PLAIN_LINES) {
    say(`${plain} lines are plain text: move them to a freeform file, and say when to open it`)
  }
  for (const block of doc.blocks) {
    if (block.kind === "when" && BUCKET.test(block.text)) {
      say(`"${block.text}" names a kind of line: name the moment its lines are for`, block.line)
    }
    if (block.kind === "taste" && !(block.reject && block.prefer)) {
      say(`"${block.winner} > ${block.loser}" needs a Reject and a Prefer with a real case each`, block.line)
    }
    const praise = PRAISE.exec(wordsOf(block))?.[1]

    if (praise && block.kind !== "text") {
      say(`"${praise}" says nothing an agent can check: name what to look for`, block.line)
    }
  }

  return checks
}
