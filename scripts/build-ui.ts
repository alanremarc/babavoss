// Bundle a React document and scan just its local dependency graph for Tailwind classes.
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { resolve, extname } from "node:path"
import { compile, optimize } from "@tailwindcss/node"
import { Scanner } from "@tailwindcss/oxide"

const hud = resolve(import.meta.dir, "../hud")
/** The theme and the utilities named in these source files. */
export async function styles(inputs: readonly string[]) {
  const sources = inputs.filter((p) => !p.includes("node_modules/") && /\.[jt]sx?$/.test(p))
  const classes = new Scanner({ sources: [] }).scanFiles(
    await Promise.all(
      sources.map(async (file) => ({ content: await readFile(file, "utf8"), extension: extname(file).slice(1) }))
    )
  )
  const css = await compile(await readFile(resolve(hud, "react.css"), "utf8"), { base: hud, onDependency: () => {} })
  return optimize(css.build(classes), { minify: true }).code
}
export async function buildUI(entry: string, out: string, name: string, define: Record<string, string> = {}) {
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    minify: true,
    metafile: true,
    define: { "process.env.NODE_ENV": JSON.stringify("production"), ...define },
  })
  if (!result.success) throw new AggregateError(result.logs, entry)
  const [script, ...rest] = result.outputs
  if (!script || rest.length) throw Error("Expected one browser script for " + entry)
  const css = await styles(Object.keys(result.metafile?.inputs ?? {}))
  await mkdir(out, { recursive: true })
  await Promise.all([Bun.write(resolve(out, name + ".js"), script), writeFile(resolve(out, name + ".css"), css)])
}
