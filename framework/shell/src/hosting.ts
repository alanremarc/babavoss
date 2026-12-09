// The shell page: bundle source on demand; built releases serve files directly. What the page is built from is installed
// by the root's door before it opens. Following the source, as in dev mode, it is built again after an edit; else it is
// built once, the page of the code the runtime runs, until it restarts. A page that does not build leaves the last one that
// did: it is served until a change builds, so a surface's broken page never takes the root's page down. Every
// page is served with the person's settings in it, so it paints in their appearance at once, and /_/settings.json gives
// them again, read from their file each time (settings/src/store.ts).
import { existsSync, readFileSync, mkdtempSync, readdirSync, statSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import type { IncomingMessage, ServerResponse } from "node:http"
import { dirname, extname, join, normalize, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import type { UiHosting } from "../../core/index.ts"
import { surfaces, SURFACES_DIR } from "../../core/provision.ts"
import { sessionDir } from "../../core/state/session-dir.ts"
import { REPOSITORY, VERSION } from "../../core/update.ts"
import { appearanceOf, choiceIn, nameOf, numbersOf, settingsOf, type Appearance, type Mode, type Settings } from "../settings/src/settings.ts"
import { clear as clearArchive, measure as measureArchive, projectHome, projectOf, sized } from "./archive.ts"
import { conventionsOf } from "./conventions.ts"
import { machineMode } from "../settings/src/system/index.ts"
import { kept, readSettings, settingsFile, writeSettings } from "../settings/src/store.ts"
import { patchPrefs, readPrefs } from "./prefs.ts"

const here = dirname(fileURLToPath(import.meta.url))
const frameworkRoot = resolve(here, "../..")

/** Where a release puts the built page, under the root's ui directory. */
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

/** The built page, served as files: index.html for every path, what it loads from under /_/. */
const built = (dir: string): Awaited<ReturnType<UiHosting>> => ({
  page: async () => readFileSync(join(dir, "index.html"), "utf8"),
  assets(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname).slice("/_/".length)
    const file = normalize(join(dir, path))

    if (!file.startsWith(dir + sep) || !existsSync(file)) return next()
    // A built file's name carries its hash, so it never changes under its name.
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "public, max-age=31536000, immutable" })
    res.end(readFileSync(file))
  },
  close: async () => {},
})

/** A page built from source: where, and from what, as the files' times. */
type Build = { dir: string; stamp: string }

const PAGES = Symbol.for("babavoss.pages")
/**
 * The last page that built, by the root's ui directory, for the process: served while a later one does not build; removed
 * when a later one builds, and as the process ends.
 */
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

/** Where the page finds the person's settings as it is served, before anything else in its head: index.html reads it. */
export const SETTINGS_ID = "babavoss-settings"

/**
 * The page with the person's settings in its head, as JSON no markup in it can close, with `paint`, what each mode is
 * painted in, its theme's name and numbers, so the page paints it before its first frame. Where the file has no appearance
 * yet, none is given, and the page paints by the cookie an older page kept until it is taken in. `machine` tells the
 * machine's mode, where it is known: what "system" means to the page, over what its browser says. With them come the
 * conventions as the runtime can tell them, which the page sets before its first frame, the mode and a motion that follows
 * the machine told again by its browser.
 */
export function withSettings(html: string, file = settingsFile(), machine: () => Mode | undefined = machineMode, prefsFile?: string): string {
  const settings = readSettings(file)
  const { appearance, ...rest } = settings
  const system = machine()
  const paint = Object.fromEntries((["light", "dark"] as const).map((mode) => [mode, painted(appearance, mode)]))
  const conventions = conventionsOf(settings, { dark: system === "dark", reduced: false })
  const prefs = prefsFile ? readPrefs(prefsFile) : undefined
  const given = {
    ...(kept(file)?.appearance === undefined ? rest : { appearance, paint, ...rest }),
    conventions,
    ...(system && { system }),
    ...(prefs && { prefs }),
  }

  return html.replace(/<head>/i, `<head><script type="application/json" id="${SETTINGS_ID}">${JSON.stringify(given).replaceAll("<", "\\u003c")}</script>`)
}

/** What a mode is painted in: its theme's name, a preset's id or dynamic, and its numbers. */
const painted = (appearance: Appearance, mode: Mode) => {
  const choice = choiceIn(appearance, mode)

  return { theme: nameOf(choice), ...numbersOf(choice) }
}

const APPEARANCE_COOKIE = "babavoss.appearance"

/**
 * The appearance a browser kept in its cookie before the settings had a file, taken into the file once: where the file
 * says no appearance of its own. Answers whether it was taken.
 */
export function migrated(cookie: string | undefined, file = settingsFile()): boolean {
  const found = new RegExp(`(?:^|;\\s*)${APPEARANCE_COOKIE.replace(".", "\\.")}=([^;]*)`).exec(cookie ?? "")?.[1]

  if (found === undefined || kept(file)?.appearance !== undefined) return false
  try {
    writeSettings(file, { ...readSettings(file), appearance: appearanceOf(JSON.parse(decodeURIComponent(found))) })

    return true
  } catch {
    return false
  }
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

const settingsPayload = (settings: Settings) => {
  const system = machineMode()

  return {
    ...settings,
    ...(system && { system }),
    version: VERSION,
    website: "https://babavoss.org",
    source: `https://github.com/${REPOSITORY}`,
  }
}

/** The person's settings and the machine's mode, at /_/settings.json (GET to read, PATCH/POST to update). */
const settingsAsset = (req: IncomingMessage, res: ServerResponse): boolean => {
  if (new URL(req.url ?? "/", "http://127.0.0.1").pathname !== "/_/settings.json") return false
  const file = settingsFile()

  migrated(req.headers.cookie, file)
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
          keys: raw.keys !== undefined ? raw.keys : current.keys,
          archive: raw.archive !== undefined ? { ...current.archive, ...(raw.archive as Record<string, unknown>) } : current.archive,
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

/** Closed-tab archive metrics and clear actions for the shell's Settings modal at /_/archive.json. */
const archiveAsset = (req: IncomingMessage, res: ServerResponse): boolean => {
  if (new URL(req.url ?? "/", "http://127.0.0.1").pathname !== "/_/archive.json") return false

  const own = sessionDir()
  const measurePayload = () => {
    if (!own) return { project: null }
    const m = measureArchive(own, readSettings(settingsFile()).archive)

    return {
      project: projectOf(projectHome(own)),
      session: { tabs: m.session.tabs, size: sized(m.session.bytes) },
      wholeProject: {
        tabs: m.project.tabs,
        sessions: m.project.sessions,
        size: sized(m.project.bytes),
        ...(m.project.running && {
          running:
            m.project.running === 1
              ? "1 other session runs now, and is left as it is"
              : `${m.project.running} other sessions run now, and are left as they are`,
        }),
      },
    }
  }

  if (req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
    res.end(JSON.stringify(measurePayload()))

    return true
  }
  if (req.method === "POST") {
    readJsonBody(req, res, (raw) => {
      const scope = raw.scope

      if (scope !== "session" && scope !== "project") {
        res.writeHead(400, { "content-type": "application/json" })
        res.end(JSON.stringify({ error: "scope must be session or project" }))

        return
      }
      if (!own) {
        res.writeHead(400, { "content-type": "application/json" })
        res.end(JSON.stringify({ error: "not running inside a session" }))

        return
      }
      try {
        const freed = clearArchive(own, scope, readSettings(settingsFile()).archive)

        res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
        res.end(JSON.stringify({ freed: { tabs: freed.tabs, sessions: freed.sessions, size: sized(freed.bytes) }, ...measurePayload() }))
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

/** The project's canonical UI preferences cache at /_/prefs.json (GET to read, PATCH/POST to merge). */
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

/**
 * Serve a built release, or build source: again on the next request after an edit where it `follow`s the source, else once;
 * each page with the person's settings and optional canonical project UI preferences.
 */
export function shellUi(dir: string | URL, { follow = true, prefsFile }: { follow?: boolean; prefsFile?: string } = {}): UiHosting {
  const hosting = pageUi(dir, follow)

  return async (server) => {
    const hosted = await hosting(server)

    return {
      page: async (path) => {
        const html = await hosted.page(path)

        return html === undefined ? html : withSettings(html, undefined, undefined, prefsFile)
      },
      assets: (req, res, next) => void (settingsAsset(req, res) || archiveAsset(req, res) || prefsAsset(req, res, prefsFile) || hosted.assets(req, res, next)),
      close: () => hosted.close(),
    }
  }
}

function pageUi(dir: string | URL, follow: boolean): UiHosting {
  const root = typeof dir === "string" ? resolve(dir) : fileURLToPath(dir)

  return async () => {
    if (existsSync(join(root, BUILT, "index.html"))) return built(join(root, BUILT))

    const pages = lastBuilt()
    /** The files' times a build last failed at, and why: not built again until they change. */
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
      // A fresh process: it sees packages installed after this runtime started. Built beside the page served, which it
      // takes the place of only once it built.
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

    /** The page served: the last that built, or why there is none. */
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

/** Every import of React, from any package: one copy for the page, the framework's, or a library's hooks would run on another. */
const REACT = /^react(?:-dom)?(?:\/.*)?$/
/** A `@source` line of a surface's stylesheet: `not`, and a path or an `inline(…)`. */
const SOURCE = /@source\s+(not\s+)?(?:(["'])(.*?)\2|(inline\([^;]*\)))\s*;/g

const balanced = (css: string) => {
  let depth = 0

  for (const brace of css.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, "").replace(/[^{}]/g, "")) {
    depth += brace === "{" ? 1 : -1
    if (depth < 0) return false
  }

  return depth === 0
}

/**
 * Synthesizes virtual page entrypoints (`index.html`, `main.tsx`, `styles.css`) in memory for a `.baba/` directory
 * from its discovered surfaces — no generated `.root/` directory on disk.
 */
function babaEntry(baba: string): Record<string, string> {
  const names = surfaces(baba)
  const paged = names.filter((name) => existsSync(join(baba, SURFACES_DIR, name, "ui/index.tsx")))
  const sources: string[] = []
  const styled = paged.flatMap((name) => {
    const file = join(baba, SURFACES_DIR, name, "ui/styles.css")

    if (!existsSync(file)) return []

    let css = readFileSync(file, "utf8")
    const at = `${SURFACES_DIR}/${name}/ui/styles.css`

    if (!balanced(css)) return [`\n/* ${at} is left out: its braces do not balance. */\n`]
    for (const [line, not = "", , path, inline] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(SOURCE)) {
      css = css.replace(line, "")
      sources.push(`@source ${not}${inline ?? JSON.stringify(relative(baba, resolve(dirname(file), path!)))};\n`)
    }

    return [`\n/* ${at} */\n@scope ([data-surface="${name}"]) {\n${css.trim()}\n}\n`]
  })

  return {
    [join(baba, "index.html")]: readFileSync(new URL("../ui/index.html", import.meta.url), "utf8"),
    [join(baba, "main.tsx")]:
      `import { createRoot } from "react-dom/client"\nimport Shell from "babavoss/shell/ui/index.tsx"\n` +
      paged.map((name, i) => `import * as p${i} from "./${SURFACES_DIR}/${name}/ui/index.tsx"\n`).join("") +
      `import "./styles.css"\n\ncreateRoot(document.getElementById("root")!).render(<Shell surfaces={{ ${paged.map((name, i) => `${JSON.stringify(name)}: p${i}`).join(", ")} }} />)\n`,
    [join(baba, "styles.css")]:
      `@import "babavoss/shell/ui/styles.css";\n\n@source ".";\n${sources.join("")}${styled.join("")}`,
  }
}

/**
 * Synthesizes virtual page entrypoints (`index.html`, `main.tsx`, `styles.css`) in memory for a standalone surface's
 * `ui/` directory, wrapping its default export with `mountSurface()` so it runs inside the Shell iframe or standalone.
 */
function surfaceEntry(uiDir: string): Record<string, string> {
  const stylesFile = join(uiDir, "styles.css")
  const hasStyles = existsSync(stylesFile)
  let scoped = ""

  if (hasStyles) {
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

/** Bundles a single standalone surface's UI (`ui/index.tsx`) into `out`, prefixed under `${basePath}/_/`. */
export async function buildSurfaceUi(uiDir: string | URL, out: string, basePath = ""): Promise<void> {
  const root = typeof uiDir === "string" ? resolve(uiDir) : fileURLToPath(uiDir)
  const prefix = `${basePath.replace(/\/$/, "")}/_/`
  const virtual = surfaceEntry(root)

  rmSync(out, { recursive: true, force: true })

  const styles = new Map<string, string>()
  const { compile } = await import("@tailwindcss/node")
  const { Scanner } = await import("@tailwindcss/oxide")
  const result = await Bun.build({
    entrypoints: [join(root, "__baba_index.html")],
    root,
    outdir: resolve(out),
    target: "browser",
    publicPath: prefix,
    files: virtual,
    plugins: [
      {
        name: "tailwind",
        setup(build) {
          build.onResolve({ filter: REACT }, (args) => ({ path: Bun.resolveSync(args.path, frameworkRoot) }))
          build.onLoad({ filter: /\.css$/ }, async (args) => {
            const base = dirname(args.path)
            const source = virtual[args.path] ?? readFileSync(args.path, "utf8")
            const compiler = await compile(source, { base, shouldRewriteUrls: true, onDependency() {} })
            const scanner = new Scanner({
              sources: [...compiler.sources, ...(compiler.root === "none" ? [] : [compiler.root ?? { base, pattern: "**/*" }])].map((source) => ({
                ...source,
                negated: false,
              })),
            })
            let css = compiler.build(scanner.scan())

            for (const match of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
              const url = match[1]!

              if (/^(?:data:|https?:|\/|#)/.test(url)) continue

              const asset = resolve(base, url)
              const name = `${Bun.hash(readFileSync(asset)).toString(16)}${extname(asset)}`

              await Bun.write(join(out, name), Bun.file(asset))
              css = css.replaceAll(url, `${prefix}${name}`)
            }

            const name = `${Bun.hash(css).toString(16)}.css`

            styles.set(name, css)

            return { contents: "", loader: "js" }
          })
        },
      },
    ],
  })

  if (!result.success) throw new AggregateError(result.logs, "surface page build failed")
  for (const [name, css] of styles) await Bun.write(join(out, name), css)

  const builtHtml = join(out, "__baba_index.html")
  const index = join(out, "index.html")

  await Bun.write(
    index,
    readFileSync(builtHtml, "utf8").replace("</head>", [...styles.keys()].map((name) => `<link rel="stylesheet" href="${prefix}${name}">`).join("") + "</head>")
  )
  rmSync(builtHtml, { force: true })
}

/**
 * Bundle the same page for source hosting and dependency-free releases. React is the framework's wherever it is imported
 * from, so a library installed in .baba/ that brought its own, or a framework installed with its own node_modules, still
 * gives the page one. When `dir` has no `index.html` (a `.baba/` directory), entrypoints are synthesized in memory.
 */
export async function buildUi(dir: string | URL, out: string): Promise<void> {
  const root = typeof dir === "string" ? resolve(dir) : fileURLToPath(dir)
  const virtual = existsSync(join(root, "index.html")) ? undefined : babaEntry(root)

  rmSync(out, { recursive: true, force: true })

  const styles = new Map<string, string>()
  let shell = false
  const { compile } = await import("@tailwindcss/node")
  const { Scanner } = await import("@tailwindcss/oxide")
  const result = await Bun.build({
    entrypoints: [join(root, "index.html")],
    root,
    outdir: resolve(out),
    target: "browser",
    publicPath: "/_/",
    ...(virtual && { files: virtual }),
    plugins: [
      {
        name: "tailwind",
        setup(build) {
          build.onResolve({ filter: REACT }, (args) => ({ path: Bun.resolveSync(args.path, frameworkRoot) }))
          // Noted only: the framework is resolved as the package it is.
          build.onResolve({ filter: /^babavoss\/(?:shell\/ui|kit)\// }, () => {
            shell = true

            return undefined
          })
          build.onLoad({ filter: /\.css$/ }, async (args) => {
            const base = dirname(args.path)
            const source = virtual?.[args.path] ?? readFileSync(args.path, "utf8")
            const compiler = await compile(source, { base, shouldRewriteUrls: true, onDependency() {} })
            const scanner = new Scanner({
              sources: [...compiler.sources, ...(compiler.root === "none" ? [] : [compiler.root ?? { base, pattern: "**/*" }])].map((source) => ({
                ...source,
                negated: false,
              })),
            })
            let css = compiler.build(scanner.scan())

            for (const match of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
              const url = match[1]!

              if (/^(?:data:|https?:|\/|#)/.test(url)) continue

              const asset = resolve(base, url)
              const name = `${Bun.hash(readFileSync(asset)).toString(16)}${extname(asset)}`

              await Bun.write(join(out, name), Bun.file(asset))
              css = css.replaceAll(url, `/_/${name}`)
            }

            const name = `${Bun.hash(css).toString(16)}.css`

            styles.set(name, css)

            return { contents: "", loader: "js" }
          })
        },
      },
    ],
  })

  if (!result.success) throw new AggregateError(result.logs, "page build failed")
  // The shell's page brings no styles of its own, so that they are compiled once: without the root's, it would show bare.
  if (shell && !styles.size)
    throw new Error("the page has no stylesheet: import one from its entry, such as ./styles.css, which imports the kit's styles.css")
  for (const [name, css] of styles) await Bun.write(join(out, name), css)

  const index = join(out, "index.html")

  await Bun.write(
    index,
    readFileSync(index, "utf8").replace("</head>", [...styles.keys()].map((name) => `<link rel="stylesheet" href="/_/${name}">`).join("") + "</head>")
  )
}
