// Skill packing helper for `baba pack` delegating to the canonical Bun + Tailwind v4 skill bundler

import { stat } from "node:fs/promises"
import { join, resolve } from "node:path"
import { packSkill } from "../daemon/registry.ts"
import type { PackSkillResult } from "../daemon/registry.ts"

async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target)

    return true
  } catch {
    return false
  }
}

export async function resolveSkillDir(skillOrPath: string, projectDir: string): Promise<string> {
  const direct = resolve(projectDir, skillOrPath)

  if (await pathExists(join(direct, "surface.json"))) {
    return direct
  }

  const inSkills = join(projectDir, "skills", skillOrPath)

  if (await pathExists(join(inSkills, "surface.json"))) {
    return inSkills
  }

  const inAgents = join(projectDir, ".agents", "skills", skillOrPath)

  if (await pathExists(join(inAgents, "surface.json"))) {
    return inAgents
  }

  const inClaude = join(projectDir, ".claude", "skills", skillOrPath)

  if (await pathExists(join(inClaude, "surface.json"))) {
    return inClaude
  }

  throw new Error(`Could not find skill "${skillOrPath}" with surface.json in ${projectDir}`)
}

export type CliPackResult = PackSkillResult

export async function packSkillDir(skillDir: string): Promise<CliPackResult> {
  return packSkill(skillDir)
}
