// Shell and standalone surface UI bundler & hosting: compiles TypeScript + Tailwind CSS on demand (or serves a
// prebuilt `dist/` release), injects the person's settings for zero-flash first paint, and serves `/_/settings.json`
// and `/_/prefs.json`.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import type { IncomingMessage, ServerResponse } from "node:http"
import { dirname, extname, join, normalize, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import type { UiHosting } from "../../core/index.ts"
import { REPOSITORY, VERSION } from "../../core/update.ts"
import { nameOf, numbersOf, settingsOf, type Settings } from "../settings/src/settings.ts"
import { readSettings, settingsFile, writeSettings } from "../settings/src/store.ts"
import { conventionsOf } from "./conventions.ts"
import { patchPrefs, readPrefs } from "./prefs.ts"

const here = dirname(fileURLToPath(import.meta.url))
const frameworkRoot = resolve(here, "../..")

/** Where a built release stores static UI assets. */
export const BUILT = "dist"

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json",
}

const built = (dir: string): Awaited<ReturnType<UiHosting>> => ({
  page: async () => readFileSync(join(dir, "index.html"), "utf8"),
  assets(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname).slice("/_/".length)
    const file = normalize(join(dir, path))

    if (!file.startsWith(dir + sep) || !existsSync(file)) return next()
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "public, max-age=31536000, immutable" })
    res.end(readFileSync(file))
  },
  close: async () => {},
})

type Build = { dir: string; stamp: string }

const PAGES = Symbol.for("babavoss.pages")

const lastBuilt = (): Map<string, Build> => {
  const held = globalThis as { [PAGES]?: Map<string, Build> }

  if (!held[PAGES]) {
    const pages = new Map<string, Build>()

    held[PAGES] = pages
    process.once("exit", () => {
      for (const page of pages.values()) rmSync(page.dir, { recursive: true, force: true })
    })
  }

  return held[PAGES]
}

export const SETTINGS_ID = "babavoss-settings"

/** Injects the person's settings, theme paint numbers, conventions, and project prefs into `<head>` before first paint. */
export function withSettings(html: string, file = settingsFile(), prefsFile?: string): string {
  const settings = readSettings(file)
  const paint = { theme: nameOf(settings.appearance.theme), ...numbersOf(settings.appearance.theme) }
  const conventions = conventionsOf(settings, { dark: false, reduced: false })
  const prefs = prefsFile ? readPrefs(prefsFile) : undefined
  const given = {
    ...settings,
    paint,
    conventions,
    ...(prefs && { prefs }),
  }

  return html.replace(/<head>/i, `<head><script type="application/json" id="${SETTINGS_ID}">${JSON.stringify(given).replaceAll("<", "\\u003c")}</script>`)
}

const MAX_JSON_BODY = 64 * 1024

const readJsonBody = (req: IncomingMessage, res: ServerResponse, onJson: (raw: Record<string, unknown>) => void) => {
  const chunks: Buffer[] = []
  let bytes = 0
  let tooLarge = false

  req.on("data", (chunk: Buffer) => {
    bytes += chunk.length
    if (bytes > MAX_JSON_BODY) {
      tooLarge = true
      return
    }
    chunks.push(chunk)
  })
  req.on("end", () => {
    if (tooLarge) {
      res.writeHead(413, { "content-type": "application/json" })
      res.end(JSON.stringify({ error: "payload too large" }))
      return
    }
    try {
      const raw: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"))

      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        res.writeHead(400, { "content-type": "application/json" })
        res.end(JSON.stringify({ error: "expected a JSON object" }))
        return
      }
      onJson(raw as Record<string, unknown>)
    } catch {
      res.writeHead(400, { "content-type": "application/json" })
      res.end(JSON.stringify({ error: "invalid JSON" }))
    }
  })
}

const settingsPayload = (settings: Settings) => ({
  ...settings,
  version: VERSION,
  website: "https://babavoss.org",
  source: `https://github.com/${REPOSITORY}`,
})

const settingsAsset = (req: IncomingMessage, res: ServerResponse): boolean => {
  if (new URL(req.url ?? "/", "http://127.0.0.1").pathname !== "/_/settings.json") return false
  const file = settingsFile()

  if (req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
    res.end(JSON.stringify(settingsPayload(readSettings(file))))

    return true
  }
  if (req.method === "PATCH" || req.method === "POST") {
    readJsonBody(req, res, (raw) => {
      try {
        const current = readSettings(file)
        const next = settingsOf({
          appearance: raw.appearance !== undefined ? raw.appearance : current.appearance,
          preferences: raw.preferences !== undefined ? { ...current.preferences, ...(raw.preferences as Record<string, unknown>) } : current.preferences,
        })

        writeSettings(file, next)
        res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
        res.end(JSON.stringify(settingsPayload(next)))
      } catch (error) {
        res.writeHead(500, { "content-type": "application/json" })
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
      }
    })

    return true
  }
  res.writeHead(405, { "content-type": "application/json" })
  res.end(JSON.stringify({ error: "method not allowed" }))

  return true
}

const prefsAsset = (req: IncomingMessage, res: ServerResponse, prefsFile: string | undefined): boolean => {
  if (!prefsFile || new URL(req.url ?? "/", "http://127.0.0.1").pathname !== "/_/prefs.json") return false
  if (req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
    res.end(JSON.stringify(readPrefs(prefsFile)))

    return true
  }
  if (req.method === "PATCH" || req.method === "POST") {
    readJsonBody(req, res, (raw) => {
      const patch: Record<string, string | null> = {}

      for (const [k, v] of Object.entries(raw)) {
        if (v === null || typeof v === "string") patch[k] = v
      }

      const next = patchPrefs(prefsFile, patch)

      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
      res.end(JSON.stringify(next))
    })

    return true
  }
  res.writeHead(405, { "content-type": "application/json" })
  res.end(JSON.stringify({ error: "method not allowed" }))

  return true
}

/** Serves the shell UI (built release or on-demand source bundle) with settings and project prefs endpoints. */
export function shellUi(dir: string | URL, { follow = true, prefsFile }: { follow?: boolean; prefsFile?: string } = {}): UiHosting {
  const hosting = pageUi(dir, follow)

  return async (server) => {
    const hosted = await hosting(server)

    return {
      page: async (path) => {
        const html = await hosted.page(path)

        return html === undefined ? html : withSettings(html, undefined, prefsFile)
      },
      assets: (req, res, next) => void (settingsAsset(req, res) || prefsAsset(req, res, prefsFile) || hosted.assets(req, res, next)),
      close: () => hosted.close(),
    }
  }
}

function pageUi(dir: string | URL, follow: boolean): UiHosting {
  const root = typeof dir === "string" ? resolve(dir) : fileURLToPath(dir)

  return async () => {
    if (existsSync(join(root, BUILT, "index.html"))) return built(join(root, BUILT))

    const pages = lastBuilt()
    let failed: { stamp: string; why: string } | undefined
    let pending: Promise<void> | undefined
    const watchDir = existsSync(join(root, "index.html")) ? dirname(root) : root
    const changed = (dir: string): string =>
      readdirSync(dir, { withFileTypes: true })
        .filter((entry) => !["node_modules", ".git", "dist", ".state", ".root"].includes(entry.name))
        .map((entry) => {
          const path = join(dir, entry.name)

          return entry.isDirectory() ? changed(path) : `${path}:${statSync(path).mtimeMs}`
        })
        .join(";")

    const ready = async () => {
      if (pending) return pending
      if (!follow && pages.has(root)) return

      const next = changed(watchDir) + changed(frameworkRoot)

      if (pages.get(root)?.stamp === next || failed?.stamp === next) return
      pending = (async () => {
        const out = mkdtempSync(join(tmpdir(), "babavoss-ui-"))
        const build = Bun.spawn([process.execPath, join(here, "../scripts/build.ts"), root, out], { stdout: "pipe", stderr: "pipe" })
        const [stdout, stderr, code] = await Promise.all([new Response(build.stdout).text(), new Response(build.stderr).text(), build.exited])

        if (code !== 0) {
          rmSync(out, { recursive: true, force: true })
          failed = { stamp: next, why: [stdout, stderr].join("\n").trim() }
          if (pages.has(root)) console.error(`the page does not build, and the last one that did is served: ${failed.why}`)

          return
        }

        const before = pages.get(root)

        failed = undefined
        pages.set(root, { dir: out, stamp: next })
        if (before) rmSync(before.dir, { recursive: true, force: true })
      })().finally(() => {
        pending = undefined
      })
      await pending
    }

    const hosted = async () => {
      await ready()

      const page = pages.get(root)

      if (!page) throw new Error(failed?.why ?? "the page was not built")

      return built(page.dir)
    }

    return {
      page: async (path) => (await hosted()).page(path),
      assets(req, res, next) {
        void hosted()
          .then((page) => page.assets(req, res, next))
          .catch((error: unknown) => {
            res.writeHead(500)
            res.end(String(error))
          })
      },
      close: async () => {
        await pending
      },
    }
  }
}

const REACT = /^react(?:-dom)?(?:\/.*)?$/

const balanced = (css: string) => {
  let depth = 0

  for (const brace of css.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, "").replace(/[^{}]/g, "")) {
    depth += brace === "{" ? 1 : -1
    if (depth < 0) return false
  }

  return depth === 0
}

function surfaceEntry(uiDir: string): Record<string, string> {
  const stylesFile = join(uiDir, "styles.css")
  let scoped = ""

  if (existsSync(stylesFile)) {
    const css = readFileSync(stylesFile, "utf8")

    scoped = balanced(css) ? `\n/* styles.css */\n${css.trim()}\n` : "\n/* styles.css is left out: its braces do not balance. */\n"
  }

  return {
    [join(uiDir, "__baba_index.html")]: readFileSync(new URL("../ui/index.html", import.meta.url), "utf8").replace("./main.tsx", "./__baba_main.tsx"),
    [join(uiDir, "__baba_main.tsx")]:
      `import { mountSurface } from "babavoss/shell/ui/index.tsx"\nimport Page from "./index.tsx"\nimport "./__baba_styles.css"\n\nmountSurface(Page)\n`,
    [join(uiDir, "__baba_styles.css")]: `@import "babavoss/shell/ui/styles.css";\n\n@source ".";\n${scoped}`,
  }
}

/**
 * Shared Bun + Tailwind v4 page bundler used by both the Shell UI and standalone skill surface UIs. Returns the files the
 * page was made of, wherever they are: each the bundle took in, each a stylesheet imports or names by url, and each
 * Tailwind scanned. Tailwind scans its declared sources and the scripts the bundle took in outside node_modules, so a page
 * is styled by the code it imports from outside its own directory too.
 */
async function bundlePage({
  entryHtml,
  root,
  out,
  publicPath,
  virtual,
  checkStyles = false,
}: {
  entryHtml: string
  root: string
  out: string
  publicPath: string
  virtual?: Record<string, string>
  checkStyles?: boolean
}): Promise<string[]> {
  rmSync(out, { recursive: true, force: true })

  const made = new Set<string>()
  const styles = new Map<string, string>()
  let usesShell = false
  const { compile } = await import("@tailwindcss/node")
  const { Scanner } = await import("@tailwindcss/oxide")
  const sheets: { base: string; compiler: Awaited<ReturnType<typeof compile>>; scanner: InstanceType<typeof Scanner>; found: string[] }[] = []
  const result = await Bun.build({
    entrypoints: [entryHtml],
    root,
    outdir: resolve(out),
    target: "browser",
    publicPath,
    metafile: true,
    ...(virtual && { files: virtual }),
    plugins: [
      {
        name: "tailwind",
        setup(build) {
          build.onResolve({ filter: REACT }, (args) => ({ path: Bun.resolveSync(args.path, frameworkRoot) }))
          if (checkStyles) {
            build.onResolve({ filter: /^babavoss\/(?:shell\/ui|kit)\// }, () => {
              usesShell = true

              return undefined
            })
          }
          // A stylesheet is built once the bundle is made, when every file Tailwind is to scan is known.
          build.onLoad({ filter: /\.css$/ }, async (args) => {
            const base = dirname(args.path)
            const source = virtual?.[args.path] ?? readFileSync(args.path, "utf8")
            const compiler = await compile(source, { base, shouldRewriteUrls: true, onDependency: (file) => void made.add(file) })
            const scanner = new Scanner({
              sources: [...compiler.sources, ...(compiler.root === "none" ? [] : [compiler.root ?? { base, pattern: "**/*" }])].map((s) => ({
                ...s,
                negated: false,
              })),
            })

            sheets.push({ base, compiler, scanner, found: scanner.scan() })

            return { contents: "", loader: "js" }
          })
        },
      },
    ],
  })

  if (!result.success) throw new AggregateError(result.logs, "page build failed")

  // The bundle names its files from the working directory; an entry given as text is no file.
  const bundled = Object.keys(result.metafile?.inputs ?? {}).map((file) => resolve(file)).filter((file) => !virtual || !(file in virtual))
  const scripts = bundled
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !file.split(sep).includes("node_modules"))
    .map((file) => ({ content: readFileSync(file, "utf8"), extension: extname(file).slice(1) }))

  for (const file of bundled) made.add(file)
  for (const { base, compiler, scanner, found } of sheets) {
    let css = compiler.build([...found, ...scanner.scanFiles(scripts)])

    for (const file of scanner.files) made.add(file)
    for (const match of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      const url = match[1]!

      if (/^(?:data:|https?:|\/|#)/.test(url)) continue

      const asset = resolve(base, url)
      const name = `${Bun.hash(readFileSync(asset)).toString(16)}${extname(asset)}`

      made.add(asset)
      await Bun.write(join(out, name), Bun.file(asset))
      css = css.replaceAll(url, `${publicPath}${name}`)
    }

    const name = `${Bun.hash(css).toString(16)}.css`

    styles.set(name, css)
  }
  if (checkStyles && usesShell && !styles.size) {
    throw new Error("the page has no stylesheet: import one from its entry, such as ./styles.css, which imports the kit's styles.css")
  }
  for (const [name, css] of styles) await Bun.write(join(out, name), css)

  const outHtml = join(out, entryHtml.endsWith("__baba_index.html") ? "__baba_index.html" : "index.html")
  const finalHtml = join(out, "index.html")
  const links = [...styles.keys()].map((name) => `<link rel="stylesheet" href="${publicPath}${name}">`).join("")

  await Bun.write(finalHtml, readFileSync(outHtml, "utf8").replace("</head>", `${links}</head>`))
  if (outHtml !== finalHtml) rmSync(outHtml, { force: true })

  return [...made]
}

/** Bundles a standalone skill surface's UI (`ui/index.tsx`) into `out`, prefixed under `${basePath}/_/`; returns the files it was made of. */
export async function buildSurfaceUi(uiDir: string | URL, out: string, basePath = ""): Promise<string[]> {
  const root = typeof uiDir === "string" ? resolve(uiDir) : fileURLToPath(uiDir)
  const publicPath = `${basePath.replace(/\/$/, "")}/_/`

  return bundlePage({
    entryHtml: join(root, "__baba_index.html"),
    root,
    out,
    publicPath,
    virtual: surfaceEntry(root),
  })
}

/** Bundles a root UI (`index.html`) into `out`, prefixed under `/_/`. */
export async function buildUi(dir: string | URL, out: string): Promise<void> {
  const root = typeof dir === "string" ? resolve(dir) : fileURLToPath(dir)

  await bundlePage({
    entryHtml: join(root, "index.html"),
    root,
    out,
    publicPath: "/_/",
    checkStyles: true,
  })
}
