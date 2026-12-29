// Bundle the framework of babas into modules that every compiled baba shares, named by their content.
import { mkdir, rm, writeFile } from "node:fs/promises"
import { basename, resolve } from "node:path"
import { styles } from "./build-ui.ts"

const hud = resolve(import.meta.dir, "../hud")
/** What a baba can import without a package of its own. */
const provided = ["voss", "react", "react/jsx-runtime", "react-dom", "react-dom/client"]
const file = (name: string) => name.replaceAll("/", "-")

// React has one export object, so a module has to name each member.
async function source(name: string) {
  if (name === "voss") return `export * from ${JSON.stringify(resolve(hud, "baba.ts"))}`
  return `export { ${(await members(name)).join(", ")} } from "${name}"\nexport { default } from "${name}"`
}
async function members(name: string) {
  return Object.keys((await import(name)) as object).filter((key) => key !== "default" && !key.startsWith("__"))
}

// Voss takes the icons a baba names out of this one file. Loading all of them would cost more than the rest together.
async function buildIcons(out: string) {
  const names = (await members("lucide-react")).filter((name) => name !== "icons")
  const built = await Bun.build({
    entrypoints: ["icons"],
    target: "browser",
    format: "esm",
    minify: { whitespace: true },
    external: ["react"],
    plugins: [
      {
        name: "icons",
        setup(build) {
          build.onResolve({ filter: /^icons$/ }, () => ({ path: resolve(hud, "icons"), namespace: "icons" }))
          build.onLoad({ filter: /.*/, namespace: "icons" }, () => ({
            contents: `export { ${names.join(", ")} } from "lucide-react"`,
            loader: "js",
          }))
        },
      },
    ],
  })
  if (!built.success) throw new AggregateError(built.logs, "Failed to build the icons")
  // Without these marks every icon counts as used.
  const code = (await built.outputs[0]!.text())
    .replace(/;__iconData\d*\.node(?=;)/g, "")
    .replaceAll("=createLucideIcon(", "=/* @__PURE__ */createLucideIcon(")
  await writeFile(resolve(out, "icons.js"), code)
}

export async function buildFramework(out: string) {
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  const entries = new Map(await Promise.all(provided.map(async (name) => [file(name), await source(name)] as const)))
  const built = await Bun.build({
    entrypoints: [...entries.keys()],
    target: "browser",
    format: "esm",
    splitting: true,
    minify: true,
    metafile: true,
    naming: { entry: "[name]-[hash].js", chunk: "[name]-[hash].js" },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    plugins: [
      {
        name: "framework",
        setup(build) {
          build.onResolve({ filter: /.*/ }, ({ path, kind }) =>
            kind === "entry-point-build" ? { path: resolve(hud, path), namespace: "framework" } : undefined
          )
          build.onLoad({ filter: /.*/, namespace: "framework" }, ({ path }) => ({
            contents: entries.get(basename(path))!,
            loader: "js",
          }))
        },
      },
    ],
  })
  if (!built.success) throw new AggregateError(built.logs, "Failed to build the framework")
  await Promise.all(built.outputs.map(async (o) => writeFile(resolve(out, basename(o.path)), await o.text())))
  const names = built.outputs.filter((o) => o.kind === "entry-point").map((o) => basename(o.path))
  const imports = Object.fromEntries(
    provided.map((key) => {
      const name = names.find((n) => n.replace(/-[a-z0-9]+\.js$/, "") === file(key))
      if (!name) throw Error("No module for " + key)
      return [key, "/_/framework/" + name]
    })
  )
  await buildIcons(out)
  const css = await styles(Object.keys(built.metafile?.inputs ?? {}))
  const style = "voss-" + Bun.hash(css).toString(36) + ".css"
  await writeFile(resolve(out, style), css)
  await writeFile(resolve(out, "framework.json"), JSON.stringify({ imports, style: "/_/framework/" + style }))
}
if (import.meta.main) await buildFramework(resolve(hud, "dist/framework"))
