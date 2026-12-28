// Scaffold a new scoped React baba without replacing an existing application.
import { copyFile, mkdir } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { buildBaba } from "./build-babas.ts"

const target = process.argv[2] ?? ""
if (!/^(skills|examples)\/[a-z0-9]+(-[a-z0-9]+)*\/babas\/[a-z0-9]+(-[a-z0-9]+)*$/.test(target)) {
  throw Error("Usage: bun run new:baba examples/<package>/babas/<name>")
}
const dir = resolve(import.meta.dir, "..", target)
await mkdir(dirname(dir), { recursive: true })
await mkdir(dir)
for (const name of ["index.html", "main.tsx", "views.json"]) {
  await copyFile(resolve(import.meta.dir, "../skills/baba-ui/assets/starter", name), resolve(dir, name))
}
await buildBaba(dir)
