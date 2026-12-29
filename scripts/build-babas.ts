// Build every conventional project baba or one explicitly selected application directory.
import { resolve, dirname } from "node:path"
import { buildUI } from "./build-ui.ts"
import { buildTools } from "./build-tools.ts"
import type { Capability } from "./build-tools.ts"

export async function buildBaba(dir: string) {
  const html = resolve(dir, "index.html")
  if (!(await Bun.file(html).exists())) throw Error("No index.html in " + dir)
  await buildUI(resolve(dir, "main.tsx"), resolve(dir, "assets/build"), "app")
  console.log("Built " + dir)
}
if (import.meta.main) {
  const folders = process.argv.slice(2)
  const approved: Record<string, Capability[]> = {
    "examples/repository": [],
    "examples/diagnostics": ["audit", "retention", "threads", "notes"],
  }
  for (const [pkg, capabilities] of Object.entries(approved)) {
    if (!folders.length || folders.some((dir) => resolve(dir).startsWith(resolve(pkg, "babas") + "/")))
      await buildTools(pkg, true, capabilities)
  }
  if (!folders.length) {
    const pattern = new Bun.Glob("{examples,skills}/*/babas/*/main.tsx")
    for (const path of pattern.scanSync({ cwd: resolve(import.meta.dir, ".."), absolute: true }))
      folders.push(dirname(path))
  }
  for (const folder of folders) await buildBaba(resolve(folder))
}
