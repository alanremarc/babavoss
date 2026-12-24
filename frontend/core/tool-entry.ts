// One tool of a folder as Studio shows it: its promptware, its firmware, and its babas

import type { ApiBabaSummary, ApiToolSummary, SkillSummary } from "../../sdk/contracts/index.ts"
import { listBabas } from "./babas.ts"
import { toolPlace } from "./studio-routes.ts"

export interface ToolEntry {
  readonly tool: string
  readonly title: string
  readonly description: string
  /** Its firmware has a screen for the person, so Studio can open a baba of it. */
  readonly opensBabas: boolean
  /** Has firmware, so it records audit events. */
  readonly hasFirmware: boolean
  readonly hasSettings: boolean
  /** The image of its firmware. */
  readonly avatar: string
  readonly promptware?: SkillSummary
  /** Newest change first. */
  readonly babas: readonly ApiBabaSummary[]
}

/** Every tool the folder has, or has babas of: those that open babas first, then by name. */
export function toolEntriesOf(
  tools: readonly ApiToolSummary[],
  promptware: readonly SkillSummary[],
  babas: readonly ApiBabaSummary[],
): readonly ToolEntry[] {
  const listed = listBabas(babas)
  const names = new Set([...tools.map((s) => s.name), ...promptware.map((p) => p.slug), ...listed.map((b) => b.tool)])

  return [...names]
    .map((name): ToolEntry => {
      const tool = tools.find((s) => s.name === name)
      const pw = promptware.find((p) => p.slug === name)

      return {
        tool: name,
        title: pw?.title || name,
        description: (tool?.broken && `Its firmware cannot be used: ${tool.broken}`) || tool?.description || pw?.posture || pw?.thesis || "",
        opensBabas: Boolean(tool?.hasUi && !tool.broken),
        hasFirmware: Boolean(tool || pw?.hasFirmware),
        hasSettings: Boolean(tool?.hasSettings),
        avatar: tool?.avatar ?? `/__avatar/firmware/${name}.svg`,
        ...(pw ? { promptware: pw } : {}),
        babas: listed.filter((b) => b.tool === name),
      }
    })
    .sort((a, b) => Number(b.opensBabas) - Number(a.opensBabas) || a.tool.localeCompare(b.tool))
}

/** The tool's own page: its promptware, or its settings when no promptware was read. */
export function toolPageOf(entry: ToolEntry): string {
  return entry.promptware?.at ?? toolPlace(entry.tool, "/settings")
}
