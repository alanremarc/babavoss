// Which harnesses have Baba's skill provisioned in the project.
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { loadConfig, sectionOf } from "../../core/config.ts"
import { ADAPTERS } from "../../core/harness/index.ts"

export type HarnessStatus = "configured" | "missing" | "disabled" | "unreadable"

export type HarnessEntry = {
  name: string
  title: string
  skill: string
  files: string[]
  status: HarnessStatus
}

export async function projectHarnesses(baba: string): Promise<HarnessEntry[]> {
  const project = dirname(baba)
  const config = await loadConfig(baba).catch(() => undefined)

  return ADAPTERS.map((adapter) => {
    let status: HarnessStatus = "unreadable"

    try {
      if (config) {
        const { enable } = sectionOf(config, adapter)

        status = !enable ? "disabled" : adapter.installed(project) ? "configured" : "missing"
      }
    } catch {}

    const skill = `${adapter.skill}/SKILL.md`
    const extras = (adapter.files ?? []).filter((f) => existsSync(join(project, f)))

    return { name: adapter.name, title: adapter.title, skill, files: [skill, ...extras], status }
  })
}
