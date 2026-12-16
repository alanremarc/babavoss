// A skill's promptware, what its agent reads: SKILL.md, then each references/*.md, read-only for Edit Mode's Promptware view.
// Reads only regular files that resolve inside the skill's directory, so a link out of it is never followed.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { join, sep } from "node:path"

export type PromptFile = { path: string; text: string; lines: number }

const MAX_BYTES = 512 * 1024

/** The skill's Markdown files, SKILL.md first and then references/*.md alphabetically; empty where there is no skill. */
export function promptware(skillDir: string): PromptFile[] {
  if (!existsSync(skillDir)) return []

  const home = realpathSync(skillDir)
  const references = join(skillDir, "references")
  const names = existsSync(references) ? readdirSync(references).filter((name) => name.endsWith(".md")).sort() : []
  const paths = ["SKILL.md", ...names.map((name) => `references/${name}`)]

  return paths.flatMap((path): PromptFile[] => {
    try {
      const real = realpathSync(join(skillDir, path))

      if (!real.startsWith(home + sep) || !statSync(real).isFile() || statSync(real).size > MAX_BYTES) return []

      const text = readFileSync(real, "utf8")

      return [{ path, text, lines: text.split("\n").length - (text.endsWith("\n") ? 1 : 0) }]
    } catch {
      return []
    }
  })
}
