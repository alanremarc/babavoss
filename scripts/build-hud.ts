// Builds hud/ into host/internal/adapters/inbound/httpapi/dist/, which the daemon embeds and serves under /__hud/

import { mkdir, readdir, rm } from "node:fs/promises"
import { dirname, extname, join, resolve } from "node:path"
import { compile, optimize } from "@tailwindcss/node"
import { Scanner } from "@tailwindcss/oxide"

const REPO_ROOT = resolve(import.meta.dir, "..")
const HUD_ROOT = join(REPO_ROOT, "hud")
const OUT_DIR = join(REPO_ROOT, "host", "internal", "adapters", "inbound", "httpapi", "dist")
const PUBLIC_PREFIX = "/__hud/"
/** Tracked in git, so that Go can embed the directory before the first build. */
const KEPT = ".gitkeep"

async function buildScript(): Promise<void> {
  const result = await Bun.build({
    entrypoints: [join(HUD_ROOT, "main.tsx")],
    outdir: OUT_DIR,
    naming: "main.js",
    target: "browser",
    format: "esm",
    minify: true,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  })
  if (!result.success) throw new Error(result.logs.map((log) => log.message).join("\n"))
}

/** Copies each local file that the stylesheet names, and points the stylesheet at the copy. */
async function copyAssets(css: string, base: string): Promise<string> {
  const urls = new Set([...css.matchAll(/url\((["']?)([^"')]+)\1\)/g)].map((match) => match[2] ?? ""))
  let rewritten = css

  for (const url of urls) {
    if (/^(?:data:|https?:|\/|#)/.test(url)) continue
    const file = Bun.file(resolve(base, url))
    if (!(await file.exists())) throw new Error(`hud/styles.css names a file that does not exist: ${url}`)
    const bytes = await file.arrayBuffer()
    const name = `asset-${Bun.hash(bytes).toString(16)}${extname(url)}`
    await Bun.write(join(OUT_DIR, name), bytes)
    rewritten = rewritten.replaceAll(url, `${PUBLIC_PREFIX}${name}`)
  }

  return rewritten
}

async function buildStyles(): Promise<void> {
  const path = join(HUD_ROOT, "styles.css")
  const base = dirname(path)
  const compiler = await compile(await Bun.file(path).text(), { base, shouldRewriteUrls: true, onDependency: () => {} })
  // `source(".")` in the stylesheet makes hud/ the only place where class names are looked for.
  const root = compiler.root === "none" || compiler.root === null ? [] : [compiler.root]
  const scanner = new Scanner({
    sources: [...root.map((source) => ({ ...source, negated: false })), ...compiler.sources],
  })
  const css = await copyAssets(compiler.build(scanner.scan()), base)
  await Bun.write(join(OUT_DIR, "styles.css"), optimize(css, { minify: true }).code)
}

/** Returns the names of the files it wrote. */
export async function buildHud(): Promise<readonly string[]> {
  await mkdir(OUT_DIR, { recursive: true })
  const stale = (await readdir(OUT_DIR)).filter((name) => name !== KEPT)
  await Promise.all(stale.map((name) => rm(join(OUT_DIR, name), { recursive: true })))
  await Promise.all([buildScript(), buildStyles()])

  return (await readdir(OUT_DIR)).filter((name) => name !== KEPT).sort()
}

if (import.meta.main) {
  const files = await buildHud()
  console.log(`hud: wrote ${files.length} files to ${OUT_DIR} (${files.join(", ")})`)
}
