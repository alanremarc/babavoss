// Start a new baba from one of the layouts without replacing an existing one.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"

const target = process.argv[2] ?? ""
const layout = process.argv[3] ?? "column"
if (
  process.argv.length > 4 ||
  !["column", "reader"].includes(layout) ||
  !/^(skills|examples)\/[a-z0-9]+(-[a-z0-9]+)*\/babas\/[a-z0-9]+(-[a-z0-9]+)*$/.test(target)
) {
  throw Error("Usage: bun run new:baba examples/<package>/babas/<name> [column|reader]")
}
const dir = resolve(import.meta.dir, "..", target)
const from = resolve(import.meta.dir, "../skills/babavoss/assets", layout)
await mkdir(dirname(dir), { recursive: true })
await mkdir(dir)
await copyFile(resolve(from, "views.json"), resolve(dir, "views.json"))
// The first screen carries the mark of the new baba, not the one of the example.
const [, pkg, , baba] = target.split("/")
const source = await readFile(resolve(from, "main.tsx"), "utf8")
await writeFile(
  resolve(dir, "main.tsx"),
  source.replaceAll('id="project/example/projects"', `id="project/${pkg}/${baba}"`)
)
