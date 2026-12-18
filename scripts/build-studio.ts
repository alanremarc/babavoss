// Builds frontend/ (React + Tailwind v4 + Inter fonts) into backend/internal/daemon/studioembed/assets/ for Go //go:embed

import { mkdir, readdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import {
  collectTailwindScanFiles,
  compileTailwindSheet,
  createBabavossBuildPlugin,
  REPO_ROOT,
  type ImportedCssSheet,
} from "./build-utils.ts"

const STUDIO_UI_ROOT = join(REPO_ROOT, "frontend")
const OUT_DIR = join(REPO_ROOT, "backend", "internal", "daemon", "studioembed", "assets")

export async function buildStudioAssetsToEmbed(): Promise<readonly string[]> {
  await rm(OUT_DIR, { recursive: true, force: true })
  await mkdir(OUT_DIR, { recursive: true })

  const entryPath = join(STUDIO_UI_ROOT, "main.tsx")
  const importedCss: ImportedCssSheet[] = []

  const buildResult = await Bun.build({
    entrypoints: [entryPath],
    outdir: OUT_DIR,
    target: "browser",
    format: "esm",
    splitting: false,
    minify: false,
    metafile: true,
    naming: {
      entry: "main.js",
      chunk: "chunk-[name]-[hash].[ext]",
      asset: "asset-[name]-[hash].[ext]",
    },
    plugins: [createBabavossBuildPlugin("babastudio-ui-and-tailwind", REPO_ROOT, importedCss)],
  })

  if (!buildResult.success) {
    const logs = buildResult.logs.map((l) => l.message).join("\n")
    throw new Error(`Bun.build failed for Baba Studio UI: ${logs}`)
  }

  const extraScripts = collectTailwindScanFiles(buildResult.metafile?.inputs)
  const cssParts: string[] = []

  for (const sheet of importedCss) {
    cssParts.push(await compileTailwindSheet(sheet.path, sheet.source, OUT_DIR, extraScripts, "/__studio/"))
  }

  await writeFile(join(OUT_DIR, "styles.css"), cssParts.join("\n"), "utf8")

  const entries = await readdir(OUT_DIR, { withFileTypes: true })

  return entries
    .filter((e) => e.isFile())
    .map((e) => e.name)
    .sort()
}

if (import.meta.main) {
  const files = await buildStudioAssetsToEmbed()
  console.log(`studioembed: wrote ${files.length} files to backend/internal/daemon/studioembed/assets/ (${files.join(", ")})`)
}
