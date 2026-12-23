// One promptware file line by line: what each line grounds, and the block a route points at

import type { LineKind, SkillDetailView } from "../../sdk/contracts/index.ts"
import { framingKey, groundedPath, headlineOf, type Grounded } from "./zoom.ts"

/** The kinds of line that say something. The rest are mechanics. */
export const SALIENT: ReadonlySet<LineKind> = new Set<LineKind>(["framing", "gate", "attend", "mute", "leap", "taste", "boundary"])
const CONTINUES = /^(?:\s{2,}|\t)/

export function splitLines(text: string): string[] {
  if (!text) {
    return []
  }
  const lines = text.replace(/\r\n/g, "\n").split("\n")

  return lines[lines.length - 1] === "" ? lines.slice(0, -1) : lines
}

export function anchorsOf(skill: SkillDetailView, file: string): Map<number, { to: string; label: string }> {
  const anchors = new Map<number, { to: string; label: string }>()
  const add = (source: { readonly file: string; readonly line?: number } | undefined, grounded: Grounded, label: string) => {
    if (source?.file === file && source.line !== undefined) {
      anchors.set(source.line, { to: groundedPath(skill.slug, grounded), label })
    }
  }

  for (const framing of skill.framings) {
    add(framing.source, { kind: "framing", id: framing.id }, framing.name)
  }
  for (const sit of skill.situations ?? []) {
    add(sit.source, { kind: "framing", id: framingKey(skill, sit.framing) }, sit.when)
  }
  for (const item of skill.cues) {
    add(item.source, { kind: "primitive", section: "cue", id: item.id }, headlineOf({ section: "cue", item }))
  }
  for (const item of skill.leaps) {
    add(item.source, { kind: "primitive", section: "leap", id: item.id }, headlineOf({ section: "leap", item }))
  }
  for (const item of skill.taste) {
    add(item.source, { kind: "primitive", section: "taste", id: item.id }, headlineOf({ section: "taste", item }))
  }

  return anchors
}

export function blockFrom(lines: string[], kinds: LineKind[] | undefined, line: number | undefined): [number, number] | undefined {
  if (line === undefined || line < 1 || line > lines.length) {
    return undefined
  }
  const kind = kinds?.[line - 1]
  let end = line

  if (!kind || !SALIENT.has(kind)) {
    return [line, end]
  }
  while (end < lines.length && kinds?.[end] === kind && (kind === "framing" || kind === "boundary" || CONTINUES.test(lines[end]!))) {
    end += 1
  }

  return [line, end]
}
