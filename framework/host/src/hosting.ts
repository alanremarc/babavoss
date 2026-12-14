// Host UI bundler & serving: serves a prebuilt `dist/` release or compiles TypeScript + Tailwind CSS on demand into
// a persistent `~/.baba/cache/shell-ui` disk cache keyed by source stamp, injects the person's settings for zero-flash
// first paint, and serves `/_/settings.json` and `/_/prefs.json`.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import { homedir, tmpdir } from "node:os"
import { dirname, extname, join, normalize, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import type { UiHosting } from "../../core/runtime/door.ts"
import { buildSurfaceUi, buildUi, MIME_TYPES } from "../../core/surface/bundle.ts"
import { REPOSITORY, VERSION } from "../../core/update.ts"
import { conventionsOf, nameOf, numbersOf, settingsOf, type Settings } from "../../ui/conventions.ts"
import { readSettings, settingsFile, writeSettings } from "../settings/src/store.ts"
import { patchPrefs, readPrefs } from "./prefs.ts"

export { buildSurfaceUi, buildUi }

const here = dirname(fileURLToPath(import.meta.url))
const frameworkRoot = resolve(here, "../..")

/** Where a built release stores static UI assets. */
export const BUILT = "dist"

const cacheRoot = () => (process.env.BABAVOSS_HOME ? join(process.env.BABAVOSS_HOME, "cache", "shell-ui") : join(homedir(), ".baba", "cache", "shell-ui"))

const built = (dir: string): Awaited<ReturnType<UiHosting>> => ({
  page: async () => readFileSync(join(dir, "index.html"), "utf8"),
  assets(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname).slice("/_/".length)
    const file = normalize(join(dir, path))

    if (!file.startsWith(dir + sep) || !existsSync(file)) return next()
    res.writeHead(200, { "content-type": MIME_TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "public, max-age=31536000, immutable" })
    res.end(readFileSync(file))
  },
  close: async () => {},
})

type Build = { dir: string; stamp: string; persistent: boolean }

const PAGES = Symbol.for("babavoss.pages")

const lastBuilt = (): Map<string, Build> => {
  const held = globalThis as { [PAGES]?: Map<string, Build> }

  if (!held[PAGES]) {
    const pages = new Map<string, Build>()

    held[PAGES] = pages
    process.once("exit", () => {
      for (const page of pages.values()) {
        if (!page.persistent) rmSync(page.dir, { recursive: true, force: true })
      }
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

/**
 * The page as it is served below `mount`: its own files, built under `/_/`, are named under `MOUNT/_/`, so one build serves
 * every session, each at its own address.
 */
export const mounted = (html: string, mount: string | undefined): string =>
  mount ? html.replaceAll(/((?:src|href)=["'])\/_\//g, `$1${mount}/_/`) : html

/**
 * Serves the shell UI (built release or on-demand source bundle) with settings and project prefs endpoints. `mount`: where
 * the page stands below its address, `/NAME`.
 */
export function shellUi(
  dir: string | URL,
  { follow = true, prefsFile, mount }: { follow?: boolean; prefsFile?: string; mount?: string } = {}
): UiHosting {
  const hosting = pageUi(dir, follow)

  return async (server) => {
    const hosted = await hosting(server)

    return {
      page: async (path) => {
        const html = await hosted.page(path)

        return html === undefined ? html : withSettings(mounted(html, mount), undefined, prefsFile)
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
    const cacheDir = join(cacheRoot(), Bun.hash(root).toString(16))
    const stampFile = join(cacheDir, ".stamp")
    let failed: { stamp: string; why: string } | undefined
    let pending: Promise<void> | undefined
    const watchDir = existsSync(join(root, "index.html")) ? dirname(root) : root
    const insideFramework = watchDir === frameworkRoot || watchDir.startsWith(frameworkRoot + sep)
    const changed = (dir: string): string =>
      readdirSync(dir, { withFileTypes: true })
        .filter((entry) => !["node_modules", ".git", "dist", ".state", ".root"].includes(entry.name))
        .map((entry) => {
          const path = join(dir, entry.name)

          return entry.isDirectory() ? changed(path) : `${path}:${statSync(path).mtimeMs}`
        })
        .join(";")
    const sourceStamp = () => (insideFramework ? changed(frameworkRoot) : `${changed(watchDir)}|${changed(frameworkRoot)}`)

    const kept = (): Build | undefined => {
      if (!existsSync(join(cacheDir, "index.html"))) return undefined
      try {
        const saved = JSON.parse(readFileSync(stampFile, "utf8")) as { stamp?: unknown }

        return typeof saved.stamp === "string" ? { dir: cacheDir, stamp: saved.stamp, persistent: true } : undefined
      } catch {
        return undefined
      }
    }

    const ready = async () => {
      if (pending) return pending
      if (!follow && pages.has(root)) return

      const next = sourceStamp()

      if (!pages.has(root)) {
        const disk = kept()

        if (disk) pages.set(root, disk)
      }
      if (pages.get(root)?.stamp === next || failed?.stamp === next) return
      pending = (async () => {
        const cacheParent = dirname(cacheDir)
        let staging: string
        let canPersist = false

        try {
          mkdirSync(cacheParent, { recursive: true })
          staging = mkdtempSync(join(cacheParent, ".build-"))
          canPersist = true
        } catch {
          staging = mkdtempSync(join(tmpdir(), "babavoss-ui-"))
        }

        const cmd = [process.execPath, join(here, "../scripts/build.ts"), root, staging, ...(follow ? ["--dev"] : [])]
        const build = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" })
        const [stdout, stderr, code] = await Promise.all([new Response(build.stdout).text(), new Response(build.stderr).text(), build.exited])

        if (code !== 0) {
          rmSync(staging, { recursive: true, force: true })
          failed = { stamp: next, why: [stdout, stderr].join("\n").trim() }
          if (pages.has(root)) console.error(`the page does not build, and the last one that did is served: ${failed.why}`)

          return
        }

        let finalDir = staging
        let persistent = false

        if (canPersist) {
          try {
            rmSync(cacheDir, { recursive: true, force: true })
            renameSync(staging, cacheDir)
            writeFileSync(stampFile, JSON.stringify({ stamp: next }))
            finalDir = cacheDir
            persistent = true
          } catch {
            // Fallback: serve from staging dir if rename fails.
          }
        }

        const before = pages.get(root)

        failed = undefined
        pages.set(root, { dir: finalDir, stamp: next, persistent })
        if (before && !before.persistent && before.dir !== finalDir) rmSync(before.dir, { recursive: true, force: true })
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
