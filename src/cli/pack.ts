// Skill packing helper for surf pack (builds dist/ with Bun.build and computes bundleSha256)

import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { dirname, join, relative, resolve } from "node:path"
import type { SurfaceManifest } from "../contracts/index.ts"
import { validateManifest } from "../core/index.ts"

async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target)

    return true
  } catch {
    return false
  }
}

async function listFilesSorted(root: string): Promise<string[]> {
  const results: string[] = []

  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true })

    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") {
        continue
      }
      const full = join(dir, entry.name)

      if (entry.isDirectory()) {
        await walk(full)
      } else if (entry.isFile()) {
        results.push(full)
      }
    }
  }

  if (await pathExists(root)) {
    await walk(root)
  }

  return results.sort((a, b) => relative(root, a).localeCompare(relative(root, b)))
}

async function hashDist(dir: string): Promise<string> {
  const files = await listFilesSorted(dir)
  const hasher = new Bun.CryptoHasher("sha256")

  for (const file of files) {
    const rel = relative(dir, file).replace(/\\/g, "/")
    const bytes = await readFile(file)
    hasher.update(`${rel}\0${bytes.byteLength}\0`)
    hasher.update(bytes)
    hasher.update("\n")
  }

  return hasher.digest("hex")
}

function defaultHtml(manifest: SurfaceManifest): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${manifest.name} — Surface OS</title>
</head>
<body>
  <div id="app"></div>
  <script type="module" src="/surface.js"></script>
</body>
</html>
`
}

export async function resolveSkillDir(skillOrPath: string, projectDir: string): Promise<string> {
  const direct = resolve(projectDir, skillOrPath)

  if (await pathExists(join(direct, "surface.json"))) {
    return direct
  }

  const inSkills = join(projectDir, "skills", skillOrPath)

  if (await pathExists(join(inSkills, "surface.json"))) {
    return inSkills
  }

  const inAgents = join(projectDir, ".agents", "skills", skillOrPath)

  if (await pathExists(join(inAgents, "surface.json"))) {
    return inAgents
  }

  throw new Error(`Could not find skill "${skillOrPath}" with surface.json in ${projectDir}`)
}

export interface CliPackResult {
  readonly skill: string
  readonly distDir: string
  readonly bundleSha256: string
  readonly files: readonly string[]
}

export async function packSkillDir(skillDir: string): Promise<CliPackResult> {
  const raw = JSON.parse(await readFile(join(skillDir, "surface.json"), "utf8")) as unknown
  const validated = validateManifest(raw)

  if (!validated.ok) {
    throw new Error(`Invalid surface.json: ${validated.errors.join("; ")}`)
  }

  const manifest = validated.manifest
  const entryPath = resolve(skillDir, manifest.entry)
  const distDir = resolve(skillDir, manifest.dist)

  await rm(distDir, { recursive: true, force: true })
  await mkdir(distDir, { recursive: true })

  const built = await Bun.build({
    entrypoints: [entryPath],
    outdir: distDir,
    target: "browser",
    format: "esm",
    splitting: true,
    naming: {
      entry: "surface.js",
      chunk: "chunk-[name]-[hash].[ext]",
      asset: "asset-[name]-[hash].[ext]",
    },
  })

  if (!built.success) {
    throw new Error(`Bun.build failed: ${built.logs.map((l) => l.message).join("\n")}`)
  }

  if (manifest.ui) {
    const uiDir = dirname(resolve(skillDir, manifest.ui))
    const customHtml = join(uiDir, "index.html")
    const customCss = join(uiDir, "styles.css")

    if (await pathExists(customHtml)) {
      await cp(customHtml, join(distDir, "index.html"))
    } else {
      await writeFile(join(distDir, "index.html"), defaultHtml(manifest), "utf8")
    }
    if (await pathExists(customCss)) {
      await cp(customCss, join(distDir, "styles.css"))
    }
  } else {
    await writeFile(join(distDir, "index.html"), defaultHtml(manifest), "utf8")
  }

  const files = (await listFilesSorted(distDir)).map((f) => relative(distDir, f).replace(/\\/g, "/"))
  const bundleSha256 = await hashDist(distDir)

  return {
    skill: manifest.name,
    distDir,
    bundleSha256,
    files,
  }
}
