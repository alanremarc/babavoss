// React + Tailwind v4 Baba Studio bundler and zero-flash HTML entrypoint renderer

import { readFileSync } from "node:fs"
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, extname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { DEFAULT_STUDIO_SETTINGS } from "../contracts/index.ts"
import type { StudioSettings } from "../contracts/index.ts"
import { compileTailwindSheet } from "./registry.ts"

const HERE = dirname(fileURLToPath(import.meta.url))
const PACKAGE_ROOT = resolve(HERE, "../..")
const STUDIO_UI_ROOT = join(PACKAGE_ROOT, "src", "studio-ui")
const KIT_ROOT = join(PACKAGE_ROOT, "src", "kit")
const KIT_STYLES_CSS = join(KIT_ROOT, "styles.css")
const REACT_SPECIFIER = /^react(?:-dom)?(?:\/.*)?$/

export interface StudioRenderOptions {
  readonly port: number
  readonly token: string
  readonly bootId?: string
  readonly projectDir: string
  readonly version?: string
  readonly settings?: StudioSettings
}

export interface StudioAssetBundle {
  readonly assets: ReadonlyMap<string, Uint8Array<ArrayBuffer>>
}

let cachedBundlePromise: Promise<StudioAssetBundle> | null = null

async function buildStudioAssets(): Promise<StudioAssetBundle> {
  const outDir = await mkdtemp(join(tmpdir(), "babastudio-ui-"))

  try {
    const entryPath = join(STUDIO_UI_ROOT, "main.tsx")
    const importedCss: Array<{ path: string; source: string }> = []

    const buildResult = await Bun.build({
      entrypoints: [entryPath],
      outdir: outDir,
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
      plugins: [
        {
          name: "babastudio-ui-and-tailwind",
          setup(build) {
            build.onResolve({ filter: REACT_SPECIFIER }, (args) => ({
              path: Bun.resolveSync(args.path, PACKAGE_ROOT),
            }))
            build.onResolve({ filter: /^babavoss\/ui$/ }, () => ({
              path: join(PACKAGE_ROOT, "src", "kit", "index.ts"),
            }))
            build.onResolve({ filter: /^babavoss\/styles\.css$/ }, () => ({
              path: KIT_STYLES_CSS,
            }))
            build.onResolve({ filter: /^babavoss\/client$/ }, () => ({
              path: join(PACKAGE_ROOT, "src", "client", "index.ts"),
            }))
            build.onResolve({ filter: /^babavoss\/core$/ }, () => ({
              path: join(PACKAGE_ROOT, "src", "core", "index.ts"),
            }))
            build.onResolve({ filter: /^babavoss\/contracts$/ }, () => ({
              path: join(PACKAGE_ROOT, "src", "contracts", "index.ts"),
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
      throw new Error(`Bun.build failed for Baba Studio UI: ${logs}`)
    }

    const bundledInputs = Object.keys(buildResult.metafile?.inputs ?? {}).map((f) => resolve(f))
    const extraScripts = bundledInputs
      .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && (!file.split(sep).includes("node_modules") || file.startsWith(KIT_ROOT + sep)))
      .map((file) => ({ content: readFileSync(file, "utf8"), extension: extname(file).slice(1) }))

    const cssParts: string[] = []

    for (const sheet of importedCss) {
      cssParts.push(await compileTailwindSheet(sheet.path, sheet.source, outDir, extraScripts, "/__studio/"))
    }

    await writeFile(join(outDir, "styles.css"), cssParts.join("\n"), "utf8")

    const entries = await readdir(outDir, { withFileTypes: true })
    const assets = new Map<string, Uint8Array<ArrayBuffer>>()

    for (const entry of entries) {
      if (!entry.isFile()) {
        continue
      }
      const bytes = await readFile(join(outDir, entry.name))
      assets.set(entry.name, Uint8Array.from(bytes))
    }

    return { assets }
  } finally {
    await rm(outDir, { recursive: true, force: true }).catch(() => {})
  }
}

export function ensureStudioBundle(): Promise<StudioAssetBundle> {
  if (!cachedBundlePromise) {
    cachedBundlePromise = buildStudioAssets().catch((err) => {
      cachedBundlePromise = null
      throw err
    })
  }

  return cachedBundlePromise
}

export function renderStudioHtml(options: StudioRenderOptions): string {
  const settings = options.settings ?? DEFAULT_STUDIO_SETTINGS
  const bootstrapJson = JSON.stringify({
    port: options.port,
    token: options.token,
    bootId: options.bootId ?? "",
    projectDir: options.projectDir,
    projectName: basename(options.projectDir) || "workspace",
    version: options.version ?? "0.92.0",
    settings,
  }).replace(/</g, "\\u003c")

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>babavoss</title>
  <script>
    window.__BABASTUDIO__ = ${bootstrapJson};
    (() => {
      const s = window.__BABASTUDIO__.settings || {};
      const root = document.documentElement;
      const prefersDark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
      const dark = s.mode === "dark" || (s.mode !== "light" && prefersDark);
      root.classList.toggle("dark", dark);
      root.classList.toggle("light", !dark);
      root.style.colorScheme = dark ? "dark" : "light";
      root.dataset.theme = s.theme === "absolutely" ? "absolutely" : (s.theme || "neutral");
      root.style.setProperty("--theme-hue", String(Number(s.hue) || 0));
      root.style.setProperty("--theme-tint", String(Number(s.tint) || 0));
      root.style.setProperty("--theme-vivid", String(Number(s.vivid) || 0));
      root.dataset.mode = dark ? "dark" : "light";
      root.dataset.side = s.side === "right" ? "right" : "left";
      root.dataset.motion = s.motion === "reduced" ? "reduced" : "full";
      const scale = typeof s.scale === "number" && Number.isFinite(s.scale) ? s.scale : 1;
      root.dataset.scale = String(scale);
      root.style.setProperty("--scale", String(scale));
    })();
  </script>
  <link rel="stylesheet" href="/__studio/styles.css" />
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/__studio/main.js"></script>
</body>
</html>
`
}
