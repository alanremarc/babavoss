// One skill of a folder as Studio shows it: its promptware, its blueprint, and its babas

import type { ApiBabaSummary, ApiSkillSummary, SkillSummary } from "../../sdk/contracts/index.ts"
import { listBabas } from "./babas.ts"
import { skillPlace } from "./studio-routes.ts"

export interface SkillEntry {
  readonly skill: string
  readonly title: string
  readonly description: string
  /** Its blueprint has a screen for the person, so Studio can open a baba of it. */
  readonly opensBabas: boolean
  /** Has a blueprint, so it records audit events. */
  readonly hasBlueprint: boolean
  readonly hasSettings: boolean
  /** The image of its blueprint. */
  readonly avatar: string
  readonly promptware?: SkillSummary
  /** Newest change first. */
  readonly babas: readonly ApiBabaSummary[]
}

/** Every skill the folder has, or has babas of: those that open babas first, then by name. */
export function skillEntriesOf(
  skills: readonly ApiSkillSummary[],
  promptware: readonly SkillSummary[],
  babas: readonly ApiBabaSummary[],
): readonly SkillEntry[] {
  const listed = listBabas(babas)
  const names = new Set([...skills.map((s) => s.name), ...promptware.map((p) => p.slug), ...listed.map((b) => b.skill)])

  return [...names]
    .map((name): SkillEntry => {
      const skill = skills.find((s) => s.name === name)
      const pw = promptware.find((p) => p.slug === name)

      return {
        skill: name,
        title: pw?.title || name,
        description: (skill?.broken && `Its firmware cannot be used: ${skill.broken}`) || skill?.description || pw?.posture || pw?.thesis || "",
        opensBabas: Boolean(skill?.hasUi && !skill.broken),
        hasBlueprint: Boolean(skill || pw?.hasBlueprint),
        hasSettings: Boolean(skill?.hasSettings),
        avatar: skill?.avatar ?? `/__avatar/blueprints/${name}.svg`,
        ...(pw ? { promptware: pw } : {}),
        babas: listed.filter((b) => b.skill === name),
      }
    })
    .sort((a, b) => Number(b.opensBabas) - Number(a.opensBabas) || a.skill.localeCompare(b.skill))
}

/** The skill's own page: its promptware, or its settings when no promptware was read. */
export function skillPageOf(entry: SkillEntry): string {
  return entry.promptware?.at ?? skillPlace(entry.skill, "/settings")
}
