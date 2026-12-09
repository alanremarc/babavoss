// The worktree's two canvas directories, read without following symlinks.
import { closeSync, constants, fstatSync, openSync, readdirSync, readSync, realpathSync } from "node:fs"
import { join } from "node:path"

export const sources = { tracked: "canvases", local: ".local/canvases" } as const
export type Source = keyof typeof sources
export type Canvas = { source: Source; name: string; html: string }

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*\.html$/
const LIMIT = 1024 * 1024

export function scan(project: string): Canvas[] {
  const root = realpathSync(project)
  const canvases: Canvas[] = []

  for (const [source, relative] of Object.entries(sources) as [Source, string][]) {
    const directory = join(root, relative)

    try {
      if (realpathSync(directory) !== directory) continue
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue
      throw error
    }

    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || !NAME.test(entry.name)) continue

      try {
        const file = openSync(join(directory, entry.name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)

        try {
          const stat = fstatSync(file)

          if (!stat.isFile() || stat.size > LIMIT) continue

          const bytes = Buffer.alloc(stat.size + 1)
          let length = 0

          while (length < bytes.length) {
            const count = readSync(file, bytes, length, bytes.length - length, null)

            if (!count) break
            length += count
          }

          if (length === stat.size) canvases.push({ source, name: entry.name.slice(0, -5), html: bytes.toString("utf8", 0, length) })
        } finally {
          closeSync(file)
        }
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code

        if (code !== "ENOENT" && code !== "ELOOP") throw error
      }
    }
  }

  return canvases
}
