// Start a new baba from one of the layouts without replacing an existing one.
import { copyFile, mkdir } from "node:fs/promises"
import { dirname, resolve } from "node:path"

const target = process.argv[2] ?? ""
const layout = process.argv[3] ?? "column"
if (
  process.argv.length > 4 ||
  !["column", "reader"].includes(layout) ||
  !/^((skills|examples)\/[a-z0-9]+(-[a-z0-9]+)*|\.local)\/babas\/[a-z0-9]+(-[a-z0-9]+)*$/.test(target)
) {
  throw Error("Usage: bun run new:baba <examples/<package>|skills/<package>|.local>/babas/<name> [column|reader]")
}
const dir = resolve(import.meta.dir, "..", target)
const from = resolve(import.meta.dir, "../skills/babavoss/assets", layout)
await mkdir(dirname(dir), { recursive: true })
await mkdir(dir)
await copyFile(resolve(from, "views.json"), resolve(dir, "views.json"))
await copyFile(resolve(from, "main.tsx"), resolve(dir, "main.tsx"))
