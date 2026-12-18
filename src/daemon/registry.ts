// Skill discovery, deterministic dist/ SHA-256 hashing, and Bun.build + Tailwind v4 skill packing

import { readFileSync } from "node:fs"
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { dirname, extname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import type { DiscoveredSkill, SkillRegistry, SkillSourceKind, SurfaceManifest } from "../contracts/index.ts"
import { validateManifest } from "../core/index.ts"

const HERE = dirname(fileURLToPath(import.meta.url))
const PACKAGE_ROOT = resolve(HERE, "../..")
const KIT_ROOT = join(PACKAGE_ROOT, "src", "kit")
const KIT_STYLES_CSS = join(KIT_ROOT, "styles.css")
const REACT_SPECIFIER = /^react(?:-dom)?(?:\/.*)?$/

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
  private readonly globalSkillDirs: readonly string[]

  constructor(globalSkillDirs?: string | readonly string[]) {
    if (!globalSkillDirs) {
      this.globalSkillDirs = []
    } else if (typeof globalSkillDirs === "string") {
      this.globalSkillDirs = [globalSkillDirs]
    } else {
      this.globalSkillDirs = globalSkillDirs
    }
  }

  async discover(projectDir: string): Promise<readonly DiscoveredSkill[]> {
    const found = new Map<string, DiscoveredSkill>()
    const roots: Array<{ dir: string; source: SkillSourceKind }> = [
      { dir: join(projectDir, "skills"), source: "project" },
      { dir: join(projectDir, ".agents", "skills"), source: "project" },
      { dir: join(projectDir, ".claude", "skills"), source: "project" },
    ]

    for (const dir of this.globalSkillDirs) {
      roots.push({ dir, source: "global" })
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

function defaultSkillHtml(manifest: SurfaceManifest, cssFiles: readonly string[]): string {
  const links = cssFiles.map((file) => `  <link rel="stylesheet" href="/${file}" />`).join("\n")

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
  <script type="module" src="/surface.js"></script>
</body>
</html>
`
}

function needsTailwind(source: string): boolean {
  return (
    source.includes("babavoss/styles.css") ||
    /@import\s+["']tailwindcss["']/.test(source) ||
    source.includes("@theme") ||
    source.includes("@apply")
  )
}

function tryResolveFromDir(specifier: string, dir: string): string | null {
  try {
    return Bun.resolveSync(specifier, dir)
  } catch {
    return null
  }
}

export async function compileTailwindSheet(
  cssPath: string,
  source: string,
  outDir: string,
  extraScripts: ReadonlyArray<{ content: string; extension: string }>,
  publicPrefix = "/",
): Promise<string> {
  const { compile, optimize } = await import("@tailwindcss/node")
  const { Scanner } = await import("@tailwindcss/oxide")
  const base = dirname(cssPath)
  const compiler = await compile(source, {
    base,
    shouldRewriteUrls: true,
    onDependency: () => {},
    customCssResolver: async (id) =>
      id === "babavoss/styles.css" ? (tryResolveFromDir(id, base) ?? KIT_STYLES_CSS) : undefined,
  })
  const scanner = new Scanner({
    sources: [
      ...compiler.sources,
      ...(compiler.root === "none" ? [] : [compiler.root ?? { base, pattern: "**/*" }]),
    ].map((s) => ({
      ...s,
      negated: false,
    })),
  })

  const found = scanner.scan()
  let css = compiler.build([...found, ...scanner.scanFiles([...extraScripts])])

  const urlPattern = /url\((["']?)([^"')]+)\1\)/g
  const rewrites = new Map<string, string>()

  for (const match of css.matchAll(urlPattern)) {
    const rawUrl = match[2]!

    if (/^(?:data:|https?:|\/|#)/.test(rawUrl) || rewrites.has(rawUrl)) {
      continue
    }
    const suffixAt = rawUrl.search(/[?#]/)
    const cleanUrl = suffixAt === -1 ? rawUrl : rawUrl.slice(0, suffixAt)
    const suffix = suffixAt === -1 ? "" : rawUrl.slice(suffixAt)

    if (!cleanUrl) {
      continue
    }

    const assetPath = resolve(base, cleanUrl)

    if (!(await pathExists(assetPath))) {
      continue
    }
    const assetBytes = await readFile(assetPath)
    const hashedName = `asset-${Bun.hash(assetBytes).toString(16)}${extname(assetPath)}`
    await writeFile(join(outDir, hashedName), assetBytes)
    rewrites.set(rawUrl, `${publicPrefix}${hashedName}${suffix}`)
  }

  if (rewrites.size > 0) {
    css = css.replace(urlPattern, (full, quote: string, rawUrl: string) => {
      const next = rewrites.get(rawUrl)

      return next ? `url(${quote}${next}${quote})` : full
    })
  }

  return optimize(css, { minify: true }).code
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

  const importedCss: Array<{ path: string; source: string }> = []

  const buildResult = await Bun.build({
    entrypoints: [entryPath],
    outdir: outDir,
    target: "browser",
    format: "esm",
    splitting: true,
    metafile: true,
    naming: {
      entry: "surface.js",
      chunk: "chunk-[name]-[hash].[ext]",
      asset: "asset-[name]-[hash].[ext]",
    },
    plugins: [
      {
        name: "babavoss-sdk-and-tailwind",
        setup(build) {
          build.onResolve({ filter: REACT_SPECIFIER }, (args) => ({
            path: tryResolveFromDir(args.path, skillDir) ?? Bun.resolveSync(args.path, PACKAGE_ROOT),
          }))
          build.onResolve({ filter: /^babavoss\/ui$/ }, (args) => ({
            path: tryResolveFromDir(args.path, skillDir) ?? join(PACKAGE_ROOT, "src", "kit", "index.ts"),
          }))
          build.onResolve({ filter: /^babavoss\/styles\.css$/ }, (args) => ({
            path: tryResolveFromDir(args.path, skillDir) ?? KIT_STYLES_CSS,
          }))
          build.onResolve({ filter: /^babavoss\/client$/ }, (args) => ({
            path: tryResolveFromDir(args.path, skillDir) ?? join(PACKAGE_ROOT, "src", "client", "index.ts"),
          }))
          build.onResolve({ filter: /^babavoss\/core$/ }, (args) => ({
            path: tryResolveFromDir(args.path, skillDir) ?? join(PACKAGE_ROOT, "src", "core", "index.ts"),
          }))
          build.onResolve({ filter: /^babavoss\/contracts$/ }, (args) => ({
            path: tryResolveFromDir(args.path, skillDir) ?? join(PACKAGE_ROOT, "src", "contracts", "index.ts"),
          }))
          build.onLoad({ filter: /\.css$/ }, (args) => {
            const source = readFileSync(args.path, "utf8")
            importedCss.push({ path: args.path, source })

            return { contents: "", loader: "js" }
          })
        },
      },
    ],
  })

  if (!buildResult.success) {
    const logs = buildResult.logs.map((l) => l.message).join("\n")
    throw new Error(`Bun.build failed for ${manifest.name}: ${logs}`)
  }

  const bundledInputs = Object.keys(buildResult.metafile?.inputs ?? {}).map((f) => resolve(f))
  const extraScripts = bundledInputs
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && (!file.split(sep).includes("node_modules") || file.startsWith(KIT_ROOT + sep)))
    .map((file) => ({ content: readFileSync(file, "utf8"), extension: extname(file).slice(1) }))

  const emittedCssFiles: string[] = []

  if (importedCss.length > 0) {
    const combinedParts: string[] = []

    for (const sheet of importedCss) {
      if (needsTailwind(sheet.source)) {
        combinedParts.push(await compileTailwindSheet(sheet.path, sheet.source, outDir, extraScripts))
      } else {
        combinedParts.push(sheet.source)
      }
    }
    await writeFile(join(outDir, "styles.css"), combinedParts.join("\n"), "utf8")
    emittedCssFiles.push("styles.css")
  }

  if (manifest.ui) {
    const uiDir = dirname(resolve(skillDir, manifest.ui))
    const customHtml = join(uiDir, "index.html")
    const customCss = join(uiDir, "styles.css")

    if (emittedCssFiles.length === 0 && (await pathExists(customCss))) {
      const cssSource = await readFile(customCss, "utf8")

      if (needsTailwind(cssSource)) {
        const compiled = await compileTailwindSheet(customCss, cssSource, outDir, extraScripts)
        await writeFile(join(outDir, "styles.css"), compiled, "utf8")
      } else {
        await cp(customCss, join(outDir, "styles.css"))
      }
      emittedCssFiles.push("styles.css")
    }

    if (await pathExists(customHtml)) {
      let html = await readFile(customHtml, "utf8")

      for (const cssFile of emittedCssFiles) {
        if (!html.includes(`/${cssFile}`) && !html.includes(`"${cssFile}"`)) {
          html = html.replace("</head>", `  <link rel="stylesheet" href="/${cssFile}" />\n</head>`)
        }
      }
      await writeFile(join(outDir, "index.html"), html, "utf8")
    } else {
      await writeFile(join(outDir, "index.html"), defaultSkillHtml(manifest, emittedCssFiles), "utf8")
    }
  } else {
    await writeFile(join(outDir, "index.html"), defaultSkillHtml(manifest, emittedCssFiles), "utf8")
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
