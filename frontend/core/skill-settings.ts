// What Studio needs for the settings of one skill: the address of its own page, and the file access it declares

import type { ApiSkillSummary } from "../../sdk/contracts/index.ts"

/** The settings page of a skill has an origin of its own, one per home. */
export function settingsPageUrl(skill: string, homeSlug: string, port: number): string {
  const home = homeSlug
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 49)
  const label = home ? `baba-settings-${home}` : "baba-settings"

  return `http://${encodeURIComponent(skill)}.${label}.localhost:${port}/?__page=settings&__home=${encodeURIComponent(homeSlug)}`
}

/** The host calls that reach the file paths a skill declares. */
export function fileAccessOf(apiSkill?: ApiSkillSummary): readonly string[] {
  const { read, write, watch } = apiSkill?.paths ?? {}

  return [read && "host.fs.read", write && "host.fs.write", watch && "host.fs.watch"].filter((call) => call !== undefined)
}
