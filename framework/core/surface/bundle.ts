// Shared Bun + Tailwind v4 page bundler and MIME type registry used by both standalone skill surfaces and the Host UI.
// Compiles TypeScript/TSX and Tailwind CSS on demand, resolves babavoss SDK entries and React to a single instance,
// rewrites relative CSS url(...) assets cleanly (preserving query/hash suffixes), and returns all contributing files.
// A page is split into parts where its code imports one late; its stylesheet is minified; a page served by the shell
// asks for each font at the shell's own address first, which the shell's page has fetched already where it is the same.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, extname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const frameworkRoot = resolve(here, "../..")
const uiRoot = join(frameworkRoot, "ui")
const REACT = /^react(?:-dom)?(?:\/.*)?$/

/** Single source of truth for static asset MIME types served under `/_/`. */
export const MIME_TYPES: Record<string, string> = {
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

const SURFACE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='4' fill='%2318181b'/%3E%3Ccircle cx='5.5' cy='6.5' r='1.5' fill='%23fafafa'/%3E%3Ccircle cx='10.5' cy='6.5' r='1.5' fill='%23fafafa'/%3E%3Crect x='4.5' y='10' width='7' height='1.6' rx='.8' fill='%23fafafa'/%3E%3C/svg%3E" />
    <title>baba</title>
    <script>
      // Apply saved appearance and conventions synchronously before first paint so there is zero theme flash.
      ;(() => {
        let p = {}
        let paint = {}
        let conventions = {}
        let motion
        try {
          const given = JSON.parse(document.getElementById("babavoss-settings")?.textContent || "{}")

          p = given.appearance || {}
          paint = given.paint || {}
          conventions = given.conventions || {}
          motion = given.preferences && given.preferences.motion
        } catch {}
        const mode = p.mode === "dark" || (p.mode !== "light" && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light"
        const root = document.documentElement

        root.classList.toggle("dark", mode === "dark")
        root.dataset.theme = paint.theme || "neutral"
        root.style.colorScheme = mode
        for (const n of ["hue", "tint", "vivid"]) root.style.setProperty("--theme-" + n, String(Number(paint[n]) || 0))
        conventions.mode = mode
        if (!motion || motion === "system") conventions.motion = matchMedia("(prefers-reduced-motion: reduce)").matches ? "reduced" : "full"
        for (const [name, value] of Object.entries(conventions)) {
          root.dataset[name] = String(value)
          if (typeof value === "number") root.style.setProperty("--" + name, String(value))
        }
      })()
    </script>
  </head>
  <body>
    <div id="root">
      <div id="babavoss-ground" class="flex h-dvh min-h-64 flex-col overflow-hidden bg-background text-body"></div>
    </div>
    <script type="module" src="./__baba_main.tsx"></script>
  </body>
</html>
`

function surfaceEntry(uiDir: string): Record<string, string> {
  const stylesFile = join(uiDir, "styles.css")
  const extra = existsSync(stylesFile) ? `\n/* styles.css */\n${readFileSync(stylesFile, "utf8").trim()}\n` : ""

  return {
    [join(uiDir, "__baba_index.html")]: SURFACE_HTML,
    [join(uiDir, "__baba_main.tsx")]:
      `import { mountSurface } from "babavoss/ui"\nimport Page from "./index.tsx"\nimport "./__baba_styles.css"\n\nmountSurface(Page)\n`,
    [join(uiDir, "__baba_styles.css")]: `@import "babavoss/styles.css";\n\n@source ".";\n${extra}`,
  }
}

export type BundlePageOptions = {
  entryHtml: string
  root: string
  out: string
  publicPath: string
  virtual?: Record<string, string>
  checkStyles?: boolean
  dev?: boolean
  /** Where another page of the same origin serves its fonts by the same names: a font is asked for there first. */
  fontsAt?: string
  /** Writes a gzip copy beside each script and stylesheet, for a host that serves it to a browser that takes it. */
  compress?: boolean
}

/** A file written beside each script and stylesheet: the same, gzipped. */
export const GZIPPED = ".gz"

/**
 * Shared Bun + Tailwind v4 page bundler used by both standalone skill surface UIs and the Host UI. Returns the files the
 * page was made of, wherever they are: each the bundle took in, each a stylesheet imports or names by url, and each
 * Tailwind scanned. Tailwind scans its declared sources and the scripts the bundle took in outside node_modules (plus
 * framework/ui), so a page is styled by the code it imports from outside its own directory too.
 */
export async function bundlePage({
  entryHtml,
  root,
  out,
  publicPath,
  virtual,
  checkStyles = false,
  dev = false,
  fontsAt,
  compress = false,
}: BundlePageOptions): Promise<string[]> {
  rmSync(out, { recursive: true, force: true })

  const made = new Set<string>()
  const styles = new Map<string, string>()
  let usesShell = false
  const { compile, optimize } = await import("@tailwindcss/node")
  const { Scanner } = await import("@tailwindcss/oxide")
  const sheets: { base: string; compiler: Awaited<ReturnType<typeof compile>>; scanner: InstanceType<typeof Scanner>; found: string[] }[] = []
  const result = await Bun.build({
    entrypoints: [entryHtml],
    root,
    outdir: resolve(out),
    target: "browser",
    publicPath,
    splitting: true,
    minify: !dev,
    define: { "process.env.NODE_ENV": dev ? '"development"' : '"production"' },
    metafile: true,
    ...(virtual && { files: virtual }),
    plugins: [
      {
        name: "tailwind",
        setup(build) {
          build.onResolve({ filter: REACT }, (args) => ({ path: Bun.resolveSync(args.path, frameworkRoot) }))
          if (checkStyles) {
            build.onResolve({ filter: /^babavoss\/(?:shell\/ui|ui|kit)(?:\/|$)/ }, () => {
              usesShell = true

              return undefined
            })
          }
          build.onResolve({ filter: /^babavoss\/core$/ }, () => ({ path: join(frameworkRoot, "core/index.ts") }))
          build.onResolve({ filter: /^babavoss\/kit$/ }, () => ({ path: join(frameworkRoot, "kit/index.ts") }))
          build.onResolve({ filter: /^babavoss\/ui$/ }, () => ({ path: join(frameworkRoot, "ui/index.tsx") }))
          build.onResolve({ filter: /^babavoss\/styles\.css$/ }, () => ({ path: join(frameworkRoot, "kit/styles.css") }))
          // A stylesheet is built once the bundle is made, when every file Tailwind is to scan is known.
          build.onLoad({ filter: /\.css$/ }, async (args) => {
            const base = dirname(args.path)
            const source = virtual?.[args.path] ?? readFileSync(args.path, "utf8")
            const compiler = await compile(source, {
              base,
              shouldRewriteUrls: true,
              onDependency: (file) => void made.add(file),
              customCssResolver: async (id) => (id === "babavoss/styles.css" ? join(frameworkRoot, "kit/styles.css") : undefined),
            })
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
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && (!file.split(sep).includes("node_modules") || file.startsWith(uiRoot + sep)))
    .map((file) => ({ content: readFileSync(file, "utf8"), extension: extname(file).slice(1) }))

  for (const file of bundled) made.add(file)

  const urlPattern = /url\((["']?)([^"')]+)\1\)/g
  const fontPattern = /url\((["']?)([^"')]+\.(?:woff2?|ttf))\1\)(\s*format\([^)]*\))?/g

  for (const { base, compiler, scanner, found } of sheets) {
    let css = compiler.build([...found, ...scanner.scanFiles(scripts)])
    const rewrites = new Map<string, string>()

    for (const file of scanner.files) made.add(file)
    for (const match of css.matchAll(urlPattern)) {
      const rawUrl = match[2]!

      if (/^(?:data:|https?:|\/|#)/.test(rawUrl) || rewrites.has(rawUrl)) continue

      const suffixAt = rawUrl.search(/[?#]/)
      const cleanUrl = suffixAt === -1 ? rawUrl : rawUrl.slice(0, suffixAt)
      const suffix = suffixAt === -1 ? "" : rawUrl.slice(suffixAt)

      if (!cleanUrl) continue

      const asset = resolve(base, cleanUrl)
      const name = `${Bun.hash(readFileSync(asset)).toString(16)}${extname(asset)}`

      made.add(asset)
      await Bun.write(join(out, name), Bun.file(asset))
      rewrites.set(rawUrl, `${publicPath}${name}${suffix}`)
    }
    if (rewrites.size) {
      css = css.replace(urlPattern, (full, quote: string, rawUrl: string) => {
        const next = rewrites.get(rawUrl)

        return next ? `url(${quote}${next}${quote})` : full
      })
    }
    // A font is a file of its content's name: asked for first where the shell serves its own, it is the one already fetched.
    if (fontsAt) {
      css = css.replace(fontPattern, (full, quote: string, url: string, format = "") =>
        url.startsWith(publicPath) ? `url(${quote}${fontsAt}${url.slice(publicPath.length)}${quote})${format}, ${full}` : full
      )
    }
    if (!dev) css = optimize(css, { minify: true }).code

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
  if (compress) {
    for (const file of readdirSync(out)) {
      if (/\.(?:js|css)$/.test(file)) writeFileSync(join(out, file + GZIPPED), Bun.gzipSync(readFileSync(join(out, file))))
    }
  }

  return [...made]
}

/** Bundles a standalone skill surface's UI (`ui/index.tsx`) into `out`, prefixed under `${basePath}/_/`; returns the files it was made of. */
export async function buildSurfaceUi(
  uiDir: string | URL,
  out: string,
  basePath = "",
  options: { dev?: boolean } = {}
): Promise<string[]> {
  const root = typeof uiDir === "string" ? resolve(uiDir) : fileURLToPath(uiDir)
  const publicPath = `${basePath.replace(/\/$/, "")}/_/`

  return bundlePage({
    entryHtml: join(root, "__baba_index.html"),
    root,
    out,
    publicPath,
    virtual: surfaceEntry(root),
    dev: options.dev,
    // Under the shell (`/_s/NAME`), the shell's own page serves the kit's fonts at `/_/`.
    ...(basePath.replace(/\/$/, "") && { fontsAt: "/_/" }),
  })
}

/** Bundles a root UI (`index.html`) into `out`, prefixed under `/_/`. */
export async function buildUi(dir: string | URL, out: string, options: { dev?: boolean } = {}): Promise<void> {
  const root = typeof dir === "string" ? resolve(dir) : fileURLToPath(dir)

  await bundlePage({
    entryHtml: join(root, "index.html"),
    root,
    out,
    publicPath: "/_/",
    checkStyles: true,
    dev: options.dev,
    compress: !options.dev,
  })
}
