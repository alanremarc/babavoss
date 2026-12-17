// Skill discovery, deterministic dist/ SHA-256 hashing, and Bun.build packing

import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { dirname, join, relative, resolve } from "node:path"
import type { DiscoveredSkill, SkillRegistry, SkillSourceKind, SurfaceManifest } from "../contracts/index.ts"
import { validateManifest } from "../core/index.ts"

async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target)

    return true
  } catch {
    return false
  }
}

async function listFilesRecursive(root: string): Promise<string[]> {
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

export async function hashDirectory(dir: string): Promise<string> {
  const files = await listFilesRecursive(dir)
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

async function hashDevSources(skillDir: string, manifest: SurfaceManifest): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256")
  const candidates = [
    join(skillDir, "surface.json"),
    resolve(skillDir, manifest.entry),
  ]

  if (manifest.ui) {
    const uiFiles = await listFilesRecursive(dirname(resolve(skillDir, manifest.ui)))
    candidates.push(...uiFiles)
  }

  const unique = [...new Set(candidates)].sort()

  for (const file of unique) {
    if (!(await pathExists(file))) {
      continue
    }
    const bytes = await readFile(file)
    const rel = relative(skillDir, file).replace(/\\/g, "/")
    hasher.update(`${rel}\0${bytes.byteLength}\0`)
    hasher.update(bytes)
  }

  return `dev:${hasher.digest("hex")}`
}

async function loadSkillAtDir(skillDir: string, source: SkillSourceKind): Promise<DiscoveredSkill | null> {
  const manifestPath = join(skillDir, "surface.json")

  if (!(await pathExists(manifestPath))) {
    return null
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(await readFile(manifestPath, "utf8"))
  } catch {
    return null
  }

  const validated = validateManifest(parsed)

  if (!validated.ok) {
    return null
  }

  const manifest = validated.manifest
  const distDir = resolve(skillDir, manifest.dist)
  const entryPath = resolve(skillDir, manifest.entry)
  const uiPath = manifest.ui ? resolve(skillDir, manifest.ui) : undefined
  const distFiles = await listFilesRecursive(distDir)
  const isPacked = distFiles.length > 0
  const bundleSha256 = isPacked
    ? await hashDirectory(distDir)
    : await hashDevSources(skillDir, manifest)

  return {
    name: manifest.name,
    dir: resolve(skillDir),
    distDir,
    entryPath,
    ...(uiPath ? { uiPath } : {}),
    manifest,
    source,
    mode: isPacked ? "packed" : "dev",
    bundleSha256,
  }
}

export class FileSkillRegistry implements SkillRegistry {
  private readonly globalSkillsDir?: string

  constructor(globalSkillsDir?: string) {
    this.globalSkillsDir = globalSkillsDir
  }

  async discover(projectDir: string): Promise<readonly DiscoveredSkill[]> {
    const found = new Map<string, DiscoveredSkill>()
    const roots: Array<{ dir: string; source: SkillSourceKind }> = [
      { dir: join(projectDir, "skills"), source: "project" },
      { dir: join(projectDir, ".agents", "skills"), source: "project" },
    ]

    if (this.globalSkillsDir) {
      roots.push({ dir: this.globalSkillsDir, source: "global" })
    }

    for (const root of roots) {
      if (!(await pathExists(root.dir))) {
        continue
      }
      const entries = await readdir(root.dir, { withFileTypes: true })

      for (const entry of entries) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) {
          continue
        }
        const candidateDir = join(root.dir, entry.name)
        const skill = await loadSkillAtDir(candidateDir, root.source)

        if (skill && !found.has(skill.name)) {
          found.set(skill.name, skill)
        }
      }
    }

    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  async find(projectDir: string, skillName: string): Promise<DiscoveredSkill | null> {
    const all = await this.discover(projectDir)

    return all.find((s) => s.name === skillName) ?? null
  }
}

export interface PackSkillResult {
  readonly skill: string
  readonly distDir: string
  readonly bundleSha256: string
  readonly files: readonly string[]
}

function defaultSkillHtml(manifest: SurfaceManifest): string {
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

export async function buildSkillBundleToDir(skillDir: string, outDir: string): Promise<readonly string[]> {
  const manifestPath = join(skillDir, "surface.json")
  const raw = JSON.parse(await readFile(manifestPath, "utf8")) as unknown
  const validated = validateManifest(raw)

  if (!validated.ok) {
    throw new Error(`Invalid surface.json in ${skillDir}: ${validated.errors.join("; ")}`)
  }

  const manifest = validated.manifest
  const entryPath = resolve(skillDir, manifest.entry)

  await rm(outDir, { recursive: true, force: true })
  await mkdir(outDir, { recursive: true })

  const buildResult = await Bun.build({
    entrypoints: [entryPath],
    outdir: outDir,
    target: "browser",
    format: "esm",
    splitting: true,
    naming: {
      entry: "surface.js",
      chunk: "chunk-[name]-[hash].[ext]",
      asset: "asset-[name]-[hash].[ext]",
    },
  })

  if (!buildResult.success) {
    const logs = buildResult.logs.map((l) => l.message).join("\n")
    throw new Error(`Bun.build failed for ${manifest.name}: ${logs}`)
  }

  if (manifest.ui) {
    const uiDir = dirname(resolve(skillDir, manifest.ui))
    const customHtml = join(uiDir, "index.html")
    const customCss = join(uiDir, "styles.css")

    if (await pathExists(customHtml)) {
      await cp(customHtml, join(outDir, "index.html"))
    } else {
      await writeFile(join(outDir, "index.html"), defaultSkillHtml(manifest), "utf8")
    }

    if (await pathExists(customCss)) {
      await cp(customCss, join(outDir, "styles.css"))
    }
  } else {
    await writeFile(join(outDir, "index.html"), defaultSkillHtml(manifest), "utf8")
  }

  const builtFiles = await listFilesRecursive(outDir)

  return builtFiles.map((f) => relative(outDir, f).replace(/\\/g, "/"))
}

export async function packSkill(skillDir: string): Promise<PackSkillResult> {
  const manifestPath = join(skillDir, "surface.json")
  const raw = JSON.parse(await readFile(manifestPath, "utf8")) as unknown
  const validated = validateManifest(raw)

  if (!validated.ok) {
    throw new Error(`Invalid surface.json in ${skillDir}: ${validated.errors.join("; ")}`)
  }

  const distDir = resolve(skillDir, validated.manifest.dist)
  const files = await buildSkillBundleToDir(skillDir, distDir)
  const bundleSha256 = await hashDirectory(distDir)

  return {
    skill: validated.manifest.name,
    distDir,
    bundleSha256,
    files,
  }
}
