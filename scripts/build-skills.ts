// Builds skills, and the test programs in tests/fixtures/: blueprint.ts into dist/blueprint.js, the firmware, and ui/index.tsx into its screen beside it

import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { basename, dirname, join, resolve } from "node:path"
import {
  collectTailwindScanFiles,
  compileTailwindSheet,
  createBabavossBuildPlugin,
  needsTailwind,
  pathExists,
  REPO_ROOT,
  type ImportedCssSheet,
} from "./build-utils.ts"

const ENTRY = "blueprint.ts"
const SCREEN = join("ui", "index.tsx")
const AVATAR = "avatar.svg"

/** The page of a screen loads `ui.js` alone: the voss runs the program, and connects the page to it. */
function buildPageHtml(title: string, cssFiles: readonly string[], hasUiScript: boolean): string {
  const head = cssFiles.map((file) => `  <link rel="stylesheet" href="/${file}" />\n`).join("")
  const script = hasUiScript ? `  <script type="module" src="/ui.js"></script>\n` : ""

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
${head}</head>
<body>
  <div id="app"></div>
${script}</body>
</html>
`
}

export async function buildSplitSkill(skillDir: string): Promise<{ name: string; files: string[] }> {
  const entryPath = resolve(skillDir, ENTRY)
  if (!(await pathExists(entryPath))) {
    throw new Error(`No ${ENTRY} in ${skillDir}`)
  }
  const name = basename(resolve(skillDir))
  const distDir = resolve(skillDir, "dist")
  const uiPath = resolve(skillDir, SCREEN)

  await rm(distDir, { recursive: true, force: true })
  await mkdir(distDir, { recursive: true })

  // Phase 1: the program, one self-contained file with no UI and no chunks, which the voss runs in QuickJS
  const phase1Result = await Bun.build({
    entrypoints: [entryPath],
    outdir: distDir,
    target: "browser",
    format: "esm",
    splitting: false,
    naming: {
      entry: "blueprint.js",
    },
    plugins: [createBabavossBuildPlugin("babavoss-phase1", skillDir)],
  })

  if (!phase1Result.success) {
    const logs = phase1Result.logs.map((l) => l.message).join("\n")
    throw new Error(`Bun.build Phase 1 failed for ${name}: ${logs}`)
  }

  const emittedCssFiles: string[] = []

  if (await pathExists(uiPath)) {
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
      throw new Error(`Bun.build Phase 2 UI failed for ${name}: ${logs}`)
    }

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
      await writeFile(join(distDir, "index.html"), buildPageHtml(name, emittedCssFiles, true), "utf8")
    }
  } else {
    await writeFile(join(distDir, "index.html"), buildPageHtml(name, [], false), "utf8")
  }

  const avatar = join(skillDir, AVATAR)

  if (await pathExists(avatar)) {
    await cp(avatar, join(distDir, AVATAR))
  }

  const entries = await readdir(distDir, { withFileTypes: true })

  return {
    name,
    files: entries.filter((e) => e.isFile()).map((e) => e.name).sort(),
  }
}

/** Builds every skill of this repository, and the test programs in `tests/fixtures/`. */
export async function buildAllBundledSkills(): Promise<void> {
  for (const root of ["skills", "tests/fixtures"]) {
    const entries = await readdir(join(REPO_ROOT, root), { withFileTypes: true })

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const skillDir = join(REPO_ROOT, root, entry.name)

      if (!entry.isDirectory() || !(await pathExists(join(skillDir, ENTRY)))) {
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
