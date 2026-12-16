// A case file: one path a person or an agent walks to see that something works, kept as Markdown in the repository. A
// short header between two `---` lines (`id`, `area`, `covers`), a `# ` title, and a numbered list under `## Steps`, each
// item pairing what to do with what to see after `**Expect:**`, which opens what is expected once per step (inside a code
// span it is only mentioned). A file that is no case says why, so it is never dropped.

export type Step = { act: string; expect: string }
/** Where a case is kept: `shared` under verification/, the regression suite; `local` under .local/verification/, this worktree's. */
export type Where = "shared" | "local"
export type Case = {
  id: string
  /** The file, from the repository's root. */
  path: string
  where: Where
  title: string
  area: string
  /** What it covers, in the file's own words. */
  covers: string
  steps: Step[]
  body: string
}
/** A case file that could not be read as a case, and why. */
export type Broken = { path: string; why: string }

const HEAD = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/
const EXPECT = "**Expect:**"

const keyOf = (line: string) => line.slice(0, Math.max(0, line.indexOf(":"))).trim()

/** A file's header fields and the text after it; undefined where it has no header. */
export const headed = (text: string): { fields: Record<string, string | undefined>; body: string } | undefined => {
  const head = HEAD.exec(text)

  if (!head) return undefined

  const fields = Object.fromEntries((head[1] ?? "").split(/\r?\n/).flatMap((line) => (keyOf(line) ? [[keyOf(line), line.slice(line.indexOf(":") + 1).trim()]] : [])))

  return { fields, body: text.slice(head[0].length).trim() }
}

/** Where `**Expect:**` stands in a step as the marker, a code span's mention of it left out. */
const markers = (item: string) => {
  const bare = item.replace(/(`+)[\s\S]*?\1/g, (span) => " ".repeat(span.length))
  const found: number[] = []

  for (let at = bare.indexOf(EXPECT); at >= 0; at = bare.indexOf(EXPECT, at + EXPECT.length)) found.push(at)

  return found
}

/** The numbered items under `## Steps`, each with its continuation lines; undefined where there is no such heading. */
const items = (body: string): string[] | undefined => {
  const lines = body.split(/\r?\n/)
  const from = lines.findIndex((line) => /^## Steps\s*$/.test(line))
  const until = lines.findIndex((line, i) => i > from && /^## /.test(line))
  const found: string[] = []

  if (from < 0) return undefined
  for (const line of lines.slice(from + 1, until < 0 ? undefined : until)) {
    if (/^\d+\.\s/.test(line)) found.push(line.replace(/^\d+\.\s+/, ""))
    else if (found.length > 0 && line.trim()) found[found.length - 1] += `\n${line.trim()}`
  }

  return found
}

/** The case a file holds, or why it holds none. */
export const parseCase = (path: string, where: Where, text: string): Case | Broken => {
  const head = headed(text)
  const id = head?.fields.id

  if (!head) return { path, why: "no header: it opens with `---`, `id: …` and `---`" }
  if (!id) return { path, why: "its header has no id" }
  if (!/^[\w.-]+$/.test(id)) return { path, why: `its id ${id} is not one word of letters, digits, dots and dashes` }

  const found = items(head.body)

  if (!found) return { path, why: "no `## Steps` heading" }
  if (found.length === 0) return { path, why: "no numbered step under `## Steps`" }

  const at = found.map(markers)
  const blind = at.findIndex((marks) => marks.length === 0)
  const twice = at.findIndex((marks) => marks.length > 1)

  if (blind >= 0) return { path, why: `step ${blind + 1} has no **Expect:**` }
  if (twice >= 0)
    return {
      path,
      why: `step ${twice + 1} has **Expect:** ${at[twice]!.length} times: it opens what is expected, once per step; to mention it in a sentence, quote it as code`,
    }

  const steps = found.map((item, i) => ({ act: item.slice(0, at[i]![0]).trim(), expect: item.slice(at[i]![0]! + EXPECT.length).trim() }))
  const empty = steps.findIndex((step) => !step.expect)

  if (empty >= 0) return { path, why: `step ${empty + 1} expects nothing after **Expect:**` }

  return {
    id,
    path,
    where,
    title: /^# (.+)$/m.exec(head.body)?.[1]?.trim() ?? id,
    area: head.fields.area ?? "",
    covers: head.fields.covers ?? "",
    steps,
    body: head.body,
  }
}

export const isCase = (it: Case | Broken): it is Case => "id" in it

/** The suite from files read: the cases, and the files that are not one, a second file of an id among them. */
export const suite = (files: { path: string; where: Where; text: string }[]): { cases: Case[]; broken: Broken[] } => {
  const cases: Case[] = []
  const broken: Broken[] = []

  for (const file of files) {
    const it = parseCase(file.path, file.where, file.text)
    const twin = isCase(it) ? cases.find((c) => c.id === it.id) : undefined

    if (!isCase(it)) broken.push(it)
    else if (twin) broken.push({ path: it.path, why: `its id ${it.id} is also ${twin.path}'s` })
    else cases.push(it)
  }

  return { cases, broken }
}
