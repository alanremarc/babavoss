// Shared Bun.build + Tailwind v4 CSS compiler helpers for Studio UI and bundled skill dist builds

import { readFileSync } from "node:fs"
import { readFile, stat, writeFile } from "node:fs/promises"
import { dirname, extname, join, resolve, sep } from "node:path"
import type { BunPlugin } from "bun"

export const REPO_ROOT = resolve(new URL("..", import.meta.url).pathname)
export const KIT_ROOT = join(REPO_ROOT, "src", "kit")
export const KIT_STYLES_CSS = join(KIT_ROOT, "styles.css")
const REACT_SPECIFIER = /^react(?:-dom)?(?:\/.*)?$/

export async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target)

    return true
  } catch {
    return false
  }
}

export function tryResolveFromDir(specifier: string, dir: string): string | null {
  try {
    return Bun.resolveSync(specifier, dir)
  } catch {
    return null
  }
}

export function needsTailwind(source: string): boolean {
  return (
    source.includes("babavoss/styles.css") ||
    /@import\s+["']tailwindcss["']/.test(source) ||
    source.includes("@theme") ||
    source.includes("@apply")
  )
}

export interface ImportedCssSheet {
  readonly path: string
  readonly source: string
}

export function createBabavossBuildPlugin(
  name: string,
  resolveFromDir: string,
  importedCss?: ImportedCssSheet[],
): BunPlugin {
  return {
    name,
    setup(build) {
      build.onResolve({ filter: REACT_SPECIFIER }, (args) => ({
        path: tryResolveFromDir(args.path, resolveFromDir) ?? Bun.resolveSync(args.path, REPO_ROOT),
      }))
      build.onResolve({ filter: /^babavoss\/ui$/ }, (args) => ({
        path: tryResolveFromDir(args.path, resolveFromDir) ?? join(REPO_ROOT, "src", "kit", "index.ts"),
      }))
      build.onResolve({ filter: /^babavoss\/styles\.css$/ }, (args) => ({
        path: tryResolveFromDir(args.path, resolveFromDir) ?? KIT_STYLES_CSS,
      }))
      build.onResolve({ filter: /^babavoss\/client$/ }, (args) => ({
        path: tryResolveFromDir(args.path, resolveFromDir) ?? join(REPO_ROOT, "src", "client", "index.ts"),
      }))
      build.onResolve({ filter: /^babavoss\/core$/ }, (args) => ({
        path: tryResolveFromDir(args.path, resolveFromDir) ?? join(REPO_ROOT, "src", "core", "index.ts"),
      }))
      build.onResolve({ filter: /^babavoss\/contracts$/ }, (args) => ({
        path: tryResolveFromDir(args.path, resolveFromDir) ?? join(REPO_ROOT, "src", "contracts", "index.ts"),
      }))
      if (importedCss) {
        build.onLoad({ filter: /\.css$/ }, (args) => {
          const source = readFileSync(args.path, "utf8")
          importedCss.push({ path: args.path, source })

          return { contents: "", loader: "js" }
        })
      }
    },
  }
}

export function collectTailwindScanFiles(metafileInputs: Record<string, unknown> | undefined): Array<{ content: string; extension: string }> {
  const bundledInputs = Object.keys(metafileInputs ?? {}).map((f) => resolve(f))

  return bundledInputs
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && (!file.split(sep).includes("node_modules") || file.startsWith(KIT_ROOT + sep)))
    .map((file) => ({ content: readFileSync(file, "utf8"), extension: extname(file).slice(1) }))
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
