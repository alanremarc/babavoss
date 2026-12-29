// Bundle browser code, local typography and licenses for the standalone Voss binary.
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { resolve } from "node:path"

import { buildFramework } from "./build-framework.ts"
import { buildUI } from "./build-ui.ts"

const hud = resolve(import.meta.dir, "../hud")
const outdir = resolve(hud, "dist")
await mkdir(outdir, { recursive: true })
for (const name of await readdir(outdir)) if (name !== ".gitkeep") await rm(resolve(outdir, name), { recursive: true })
await buildUI(resolve(hud, "views/player.tsx"), outdir, "player")
const home = resolve(hud, "babas/home")
await buildUI(resolve(home, "main.tsx"), resolve(outdir, "home/assets/build"), "app")
for (const file of ["index.html", "views.json"]) await copyFile(resolve(home, file), resolve(outdir, "home", file))
await buildFramework(resolve(outdir, "framework"))
const built = await Bun.build({
  entrypoints: [resolve(hud, "adapters/sdk.ts"), resolve(hud, "ui/ui.js")],
  naming: "[name].[ext]",
  target: "browser",
  format: "iife",
  minify: true,
  outdir,
})
if (!built.success) throw new AggregateError(built.logs, "Failed to build Voss")
const inter = resolve(hud, "node_modules/@fontsource-variable/inter")
await copyFile(resolve(inter, "files/inter-latin-wght-normal.woff2"), resolve(outdir, "inter.woff2"))
const licenses = await Promise.all(
  [resolve(inter, "LICENSE"), resolve(hud, "node_modules/lucide/LICENSE")].map((p) => readFile(p, "utf8"))
)
await writeFile(resolve(outdir, "licenses.txt"), licenses.join("\n\n"))
