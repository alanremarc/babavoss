// Scaffold a new scoped React baba without replacing an existing application.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { buildBaba } from "./build-babas.ts"

const target = process.argv[2] ?? ""
const layout = process.argv[3] ?? "levels"
if (
  process.argv.length > 4 ||
  !["levels", "inspector", "reader"].includes(layout) ||
  !/^(skills|examples)\/[a-z0-9]+(-[a-z0-9]+)*\/babas\/[a-z0-9]+(-[a-z0-9]+)*$/.test(target)
) {
  throw Error("Usage: bun run new:baba examples/<package>/babas/<name> [levels|inspector|reader]")
}
const dir = resolve(import.meta.dir, "..", target)
await mkdir(dirname(dir), { recursive: true })
await mkdir(dir)
for (const name of ["index.html", "main.tsx", "views.json"]) {
  await copyFile(
    resolve(import.meta.dir, "../skills/babavoss/assets", layout === "inspector" ? "starter" : layout, name),
    resolve(dir, name)
  )
}
// The first screen carries the mark of the new baba, not the one of the example.
const [, pkg, , baba] = target.split("/")
const main = resolve(dir, "main.tsx")
await writeFile(
  main,
  (await readFile(main, "utf8")).replaceAll('id="project/example/projects"', `id="project/${pkg}/${baba}"`)
)
await buildBaba(dir)
