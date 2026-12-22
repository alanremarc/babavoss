// Builds skills, and the test programs in tests/fixtures/, into dist/blueprint.js (the program) and dist/ui.js + styles.css (its UI)

import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import type { BlueprintManifest } from "../sdk/contracts/index.ts"
import {
  collectTailwindScanFiles,
  compileTailwindSheet,
  createBabavossBuildPlugin,
  needsTailwind,
  pathExists,
  REPO_ROOT,
  type ImportedCssSheet,
} from "./build-utils.ts"

/** A blueprint, and the bundle built from it. Skills written before babas say `surface`, and their dist/ keeps that name. */
const BLUEPRINT_FILES = [
  { manifest: "blueprint.json", bundle: "blueprint.js" },
  { manifest: "surface.json", bundle: "surface.js" },
] as const

type BlueprintFiles = (typeof BLUEPRINT_FILES)[number]

async function findBlueprint(skillDir: string): Promise<BlueprintFiles | undefined> {
  for (const files of BLUEPRINT_FILES) {
    if (await pathExists(join(skillDir, files.manifest))) {
      return files
    }
  }

  return undefined
}

function buildSplitSkillHtml(manifest: BlueprintManifest, bundle: string, cssFiles: readonly string[], hasUiScript: boolean): string {
  const links = cssFiles.map((file) => `  <link rel="stylesheet" href="/${file}" />`).join("\n")
  const scripts = [
    `  <script type="module" src="/${bundle}"></script>`,
    ...(hasUiScript ? [`  <script type="module" src="/ui.js"></script>`] : []),
  ].join("\n")

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${manifest.name}</title>
${links}
</head>
<body>
  <div id="app"></div>
${scripts}
</body>
</html>
`
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/

function parseSkillManifest(raw: unknown, file: string): BlueprintManifest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`Invalid ${file}: expected JSON object`)
  }
  const rec = raw as Record<string, unknown>
  const errors: string[] = []
  if (rec.schemaVersion !== 1) errors.push("schemaVersion must equal 1")
  if (typeof rec.name !== "string" || !SLUG_RE.test(rec.name)) errors.push("name must be a lowercase slug")
  for (const field of ["version", "description", "entry", "dist"] as const) {
    if (typeof rec[field] !== "string" || rec[field].trim() === "") errors.push(`${field} must be a non-empty string`)
  }
  if (rec.ui !== undefined && (typeof rec.ui !== "string" || rec.ui.trim() === "")) {
    errors.push("ui must be a non-empty string when provided")
  }
  if (rec.settings !== undefined && typeof rec.settings !== "boolean") {
    errors.push("settings must be a boolean when provided")
  }
  if (errors.length > 0) {
    throw new Error(`Invalid ${file}: ${errors.join("; ")}`)
  }
  return rec as unknown as BlueprintManifest
}

export async function buildSplitSkill(skillDir: string): Promise<{ name: string; files: string[] }> {
  const blueprint = await findBlueprint(skillDir)
  if (!blueprint) {
    throw new Error(`No blueprint.json in ${skillDir}`)
  }
  const manifestPath = join(skillDir, blueprint.manifest)
  const manifest = parseSkillManifest(JSON.parse(await readFile(manifestPath, "utf8")), manifestPath)
  const entryPath = resolve(skillDir, manifest.entry)
  const distDir = resolve(skillDir, manifest.dist)

  await rm(distDir, { recursive: true, force: true })
  await mkdir(distDir, { recursive: true })

  // Phase 1: one self-contained file with no UI and no chunks, so it runs in QuickJS and in browsers
  const phase1Result = await Bun.build({
    entrypoints: [entryPath],
    outdir: distDir,
    target: "browser",
    format: "esm",
    splitting: false,
    naming: {
      entry: blueprint.bundle,
    },
    plugins: [createBabavossBuildPlugin("babavoss-phase1", skillDir)],
  })

  if (!phase1Result.success) {
    const logs = phase1Result.logs.map((l) => l.message).join("\n")
    throw new Error(`Bun.build Phase 1 failed for ${manifest.name}: ${logs}`)
  }

  const emittedCssFiles: string[] = []
  let hasUiScript = false

  if (manifest.ui) {
    const uiPath = resolve(skillDir, manifest.ui)
    const uiDir = dirname(uiPath)
    const importedCss: ImportedCssSheet[] = []

    const phase2Result = await Bun.build({
      entrypoints: [uiPath],
      outdir: distDir,
      target: "browser",
      format: "esm",
      splitting: true,
      metafile: true,
      naming: {
        entry: "ui.js",
        chunk: "chunk-[name]-[hash].[ext]",
        asset: "asset-[name]-[hash].[ext]",
      },
      plugins: [createBabavossBuildPlugin("babavoss-phase2-ui", skillDir, importedCss)],
    })

    if (!phase2Result.success) {
      const logs = phase2Result.logs.map((l) => l.message).join("\n")
      throw new Error(`Bun.build Phase 2 UI failed for ${manifest.name}: ${logs}`)
    }
    hasUiScript = true

    const extraScripts = collectTailwindScanFiles(phase2Result.metafile?.inputs)

    if (importedCss.length > 0) {
      const combinedParts: string[] = []

      for (const sheet of importedCss) {
        if (needsTailwind(sheet.source)) {
          combinedParts.push(await compileTailwindSheet(sheet.path, sheet.source, distDir, extraScripts))
        } else {
          combinedParts.push(sheet.source)
        }
      }
      await writeFile(join(distDir, "styles.css"), combinedParts.join("\n"), "utf8")
      emittedCssFiles.push("styles.css")
    } else {
      const customCss = join(uiDir, "styles.css")

      if (await pathExists(customCss)) {
        const cssSource = await readFile(customCss, "utf8")

        if (needsTailwind(cssSource)) {
          const compiled = await compileTailwindSheet(customCss, cssSource, distDir, extraScripts)
          await writeFile(join(distDir, "styles.css"), compiled, "utf8")
        } else {
          await cp(customCss, join(distDir, "styles.css"))
        }
        emittedCssFiles.push("styles.css")
      }
    }

    const customHtml = join(uiDir, "index.html")

    if (await pathExists(customHtml)) {
      let html = await readFile(customHtml, "utf8")

      for (const cssFile of emittedCssFiles) {
        if (!html.includes(`/${cssFile}`) && !html.includes(`"${cssFile}"`)) {
          html = html.replace("</head>", `  <link rel="stylesheet" href="/${cssFile}" />\n</head>`)
        }
      }
      await writeFile(join(distDir, "index.html"), html, "utf8")
    } else {
      await writeFile(join(distDir, "index.html"), buildSplitSkillHtml(manifest, blueprint.bundle, emittedCssFiles, hasUiScript), "utf8")
    }
  } else {
    await writeFile(join(distDir, "index.html"), buildSplitSkillHtml(manifest, blueprint.bundle, emittedCssFiles, false), "utf8")
  }

  const entries = await readdir(distDir, { withFileTypes: true })

  return {
    name: manifest.name,
    files: entries.filter((e) => e.isFile()).map((e) => e.name).sort(),
  }
}

/** Builds every skill of this repository, and the test programs in `tests/fixtures/`. */
export async function buildAllBundledSkills(): Promise<void> {
  for (const root of ["skills", "tests/fixtures"]) {
    const entries = await readdir(join(REPO_ROOT, root), { withFileTypes: true })

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const skillDir = join(REPO_ROOT, root, entry.name)

      if (!entry.isDirectory() || !(await findBlueprint(skillDir))) {
        continue
      }
      const result = await buildSplitSkill(skillDir)
      console.log(`${root}/${result.name}/dist: ${result.files.length} files (${result.files.join(", ")})`)
    }
  }
}

if (import.meta.main) {
  await buildAllBundledSkills()
}
