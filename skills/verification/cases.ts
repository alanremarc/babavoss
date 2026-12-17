// Pure markdown verification case parser ported from main's skills/verification/baba/src/cases.ts

export interface StepSpec {
  readonly act: string
  readonly expect: string
}

export type Where = "shared" | "local"

export interface VerificationCase {
  readonly id: string
  readonly path: string
  readonly where: Where
  readonly title: string
  readonly area: string
  readonly covers: string
  readonly steps: readonly StepSpec[]
  readonly body: string
}

export interface BrokenCase {
  readonly path: string
  readonly why: string
}

const HEAD = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/
const EXPECT = "**Expect:**"

function keyOf(line: string): string {
  return line.slice(0, Math.max(0, line.indexOf(":"))).trim()
}

export function headed(text: string): { readonly fields: Record<string, string | undefined>; readonly body: string } | undefined {
  const head = HEAD.exec(text)

  if (!head) {
    return undefined
  }

  const fields = Object.fromEntries(
    (head[1] ?? "")
      .split(/\r?\n/)
      .flatMap((line) => (keyOf(line) ? [[keyOf(line), line.slice(line.indexOf(":") + 1).trim()]] : [])),
  )

  return { fields, body: text.slice(head[0].length).trim() }
}

function markers(item: string): number[] {
  const bare = item.replace(/(`+)[\s\S]*?\1/g, (span) => " ".repeat(span.length))
  const found: number[] = []

  for (let at = bare.indexOf(EXPECT); at >= 0; at = bare.indexOf(EXPECT, at + EXPECT.length)) {
    found.push(at)
  }

  return found
}

function items(body: string): string[] | undefined {
  const lines = body.split(/\r?\n/)
  const from = lines.findIndex((line) => /^## Steps\s*$/.test(line))
  const until = lines.findIndex((line, i) => i > from && /^## /.test(line))
  const found: string[] = []

  if (from < 0) {
    return undefined
  }
  for (const line of lines.slice(from + 1, until < 0 ? undefined : until)) {
    if (/^\d+\.\s/.test(line)) {
      found.push(line.replace(/^\d+\.\s+/, ""))
    } else if (found.length > 0 && line.trim()) {
      found[found.length - 1] += `\n${line.trim()}`
    }
  }

  return found
}

export function parseCase(path: string, where: Where, text: string): VerificationCase | BrokenCase {
  const head = headed(text)
  const id = head?.fields.id

  if (!head) {
    return { path, why: "no header: it opens with `---`, `id: …` and `---`" }
  }
  if (!id) {
    return { path, why: "its header has no id" }
  }
  if (!/^[\w.-]+$/.test(id)) {
    return { path, why: `its id ${id} is not one word of letters, digits, dots and dashes` }
  }

  const found = items(head.body)

  if (!found) {
    return { path, why: "no `## Steps` heading" }
  }
  if (found.length === 0) {
    return { path, why: "no numbered step under `## Steps`" }
  }

  const at = found.map(markers)
  const blind = at.findIndex((marks) => marks.length === 0)
  const twice = at.findIndex((marks) => marks.length > 1)

  if (blind >= 0) {
    return { path, why: `step ${blind + 1} has no **Expect:**` }
  }
  if (twice >= 0) {
    return {
      path,
      why: `step ${twice + 1} has **Expect:** ${at[twice]!.length} times: quote mentions in backticks`,
    }
  }

  const steps = found.map((item, i) => ({
    act: item.slice(0, at[i]![0]).trim(),
    expect: item.slice(at[i]![0]! + EXPECT.length).trim(),
  }))
  const empty = steps.findIndex((step) => !step.expect)

  if (empty >= 0) {
    return { path, why: `step ${empty + 1} expects nothing after **Expect:**` }
  }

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

export function isCase(it: VerificationCase | BrokenCase): it is VerificationCase {
  return "id" in it
}

export function parseSuite(files: readonly { readonly path: string; readonly where: Where; readonly text: string }[]): {
  readonly cases: VerificationCase[]
  readonly broken: BrokenCase[]
} {
  const cases: VerificationCase[] = []
  const broken: BrokenCase[] = []

  for (const file of files) {
    const it = parseCase(file.path, file.where, file.text)
    const twin = isCase(it) ? cases.find((c) => c.id === it.id) : undefined

    if (!isCase(it)) {
      broken.push(it)
    } else if (twin) {
      broken.push({ path: it.path, why: `its id ${it.id} is also ${twin.path}'s` })
    } else {
      cases.push(it)
    }
  }

  return { cases, broken }
}
