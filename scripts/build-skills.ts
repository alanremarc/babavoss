// Builds tools, and the test tools in tests/fixtures/: firmware.ts into firmware.js, one file, and ui/ into the screen/ folder beside it

import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { basename, dirname, join, relative, resolve } from "node:path"
import {
  collectTailwindScanFiles,
  compileTailwindSheet,
  createBabavossBuildPlugin,
  needsTailwind,
  pathExists,
  REPO_ROOT,
  type ImportedCssSheet,
} from "./build-utils.ts"

const ENTRY = "firmware.ts"
const FIRMWARE = "firmware.js"
const UI_ENTRY = join("ui", "index.tsx")
const SCREEN = "screen"

/** The page of a screen loads `ui.js` alone: the voss runs the firmware, and connects the page to it. */
function buildPageHtml(title: string, cssFiles: readonly string[]): string {
  const head = cssFiles.map((file) => `  <link rel="stylesheet" href="/${file}" />\n`).join("")

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
${head}</head>
<body>
  <div id="app"></div>
  <script type="module" src="/ui.js"></script>
</body>
</html>
`
}

/** Builds beside the last build and then puts the result in its place, so that a voss that watches the folder never reads half a file. */
export async function buildSplitSkill(skillDir: string): Promise<{ name: string; files: string[] }> {
  const entryPath = resolve(skillDir, ENTRY)
  if (!(await pathExists(entryPath))) {
    throw new Error(`No ${ENTRY} in ${skillDir}`)
  }
  const name = basename(resolve(skillDir))
  const workDir = await mkdtemp(join(resolve(skillDir), ".build-"))

  try {
    await buildInto(workDir, skillDir, name)

    const built = await listFiles(workDir)

    await putInPlace(workDir, skillDir)

    return { name, files: built }
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true })

  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort()
}

async function putInPlace(workDir: string, skillDir: string): Promise<void> {
  const screen = join(skillDir, SCREEN)
  const next = join(workDir, SCREEN)

  if (await pathExists(screen)) {
    await rename(screen, join(workDir, "last-screen"))
  }
  if (await pathExists(next)) {
    await rename(next, screen)
  }
  await rename(join(workDir, FIRMWARE), join(skillDir, FIRMWARE))
}

async function buildInto(workDir: string, skillDir: string, name: string): Promise<void> {
  const entryPath = resolve(skillDir, ENTRY)
  const uiPath = resolve(skillDir, UI_ENTRY)
  const screenDir = join(workDir, SCREEN)

  // Phase 1: the firmware, one self-contained file with no UI and no chunks, which the voss runs in QuickJS
  const phase1Result = await Bun.build({
    entrypoints: [entryPath],
    outdir: workDir,
    target: "browser",
    format: "esm",
    splitting: false,
    naming: {
      entry: FIRMWARE,
    },
    plugins: [createBabavossBuildPlugin("babavoss-phase1", skillDir)],
  })

  if (!phase1Result.success) {
    const logs = phase1Result.logs.map((l) => l.message).join("\n")
    throw new Error(`Bun.build Phase 1 failed for ${name}: ${logs}`)
  }

  const emittedCssFiles: string[] = []

  if (await pathExists(uiPath)) {
    await mkdir(screenDir)

    const uiDir = dirname(uiPath)
    const importedCss: ImportedCssSheet[] = []

    const phase2Result = await Bun.build({
      entrypoints: [uiPath],
      outdir: screenDir,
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
          combinedParts.push(await compileTailwindSheet(sheet.path, sheet.source, screenDir, extraScripts))
        } else {
          combinedParts.push(sheet.source)
        }
      }
      await writeFile(join(screenDir, "styles.css"), combinedParts.join("\n"), "utf8")
      emittedCssFiles.push("styles.css")
    } else {
      const customCss = join(uiDir, "styles.css")

      if (await pathExists(customCss)) {
        const cssSource = await readFile(customCss, "utf8")

        if (needsTailwind(cssSource)) {
          const compiled = await compileTailwindSheet(customCss, cssSource, screenDir, extraScripts)
          await writeFile(join(screenDir, "styles.css"), compiled, "utf8")
        } else {
          await cp(customCss, join(screenDir, "styles.css"))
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
      await writeFile(join(screenDir, "index.html"), html, "utf8")
    } else {
      await writeFile(join(screenDir, "index.html"), buildPageHtml(name, emittedCssFiles), "utf8")
    }
  }
}

/** Builds every tool of this repository, and the test tools in `tests/fixtures/`. */
export async function buildAllBundledSkills(): Promise<void> {
  for (const root of ["skills", "tests/fixtures"]) {
    const entries = await readdir(join(REPO_ROOT, root), { withFileTypes: true })

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const skillDir = join(REPO_ROOT, root, entry.name)

      if (!entry.isDirectory() || !(await pathExists(join(skillDir, ENTRY)))) {
        continue
      }
      const result = await buildSplitSkill(skillDir)
      console.log(`${root}/${result.name}: ${result.files.length} files (${result.files.join(", ")})`)
    }
  }
}

if (import.meta.main) {
  await buildAllBundledSkills()
}
