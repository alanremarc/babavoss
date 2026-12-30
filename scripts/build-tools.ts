// Compile explicitly selected, trusted skills into data-only discovery metadata.
import { createHash } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { basename, dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import * as contract from "../hud/contracts/tools.ts"
import type { Package } from "../hud/contracts/tools.ts"

/** A source that needs a grant beyond the one for its package. */
export type Capability = "audit" | "retention" | "sealed" | "threads" | "notes" | "command" | "origins"
const slug = /^[a-z0-9]+(-[a-z0-9]+)*$/
// The command line writes `wasTitle` as `--was-title`.
const inputName = /^[a-z][a-z0-9]*([A-Z-][a-z0-9]+)*$/
// A package of another project imports the contract by the same name.
const contractFile = resolve(import.meta.dir, "../hud/contracts/tools.ts")
Bun.plugin({
  name: "contract",
  setup: (build) => void build.module("@voss/tools", () => ({ exports: contract, loader: "object" })),
})

function check(tools: Package["tools"]) {
  for (const [name, { spec }] of Object.entries(tools)) {
    const [group, method, ...rest] = name.split(".")
    if (!group || !method || rest.length || !slug.test(group) || !slug.test(method))
      throw Error("Expected group.method: " + name)
    for (const key of Object.keys(spec.input))
      if (!inputName.test(key) || key === "help")
        throw Error("Invalid input name in " + name + ": " + key + ". Write it as wasTitle")
  }
}

/** Where an approval is written. Without one the package is only generated. */
type Grant = { grants: string; scope: string }
const checkoutGrant: Grant = { grants: resolve("dist/grants"), scope: "project" }

export async function buildTools(folder: string, grant?: Grant, capabilities: Capability[] = []) {
  const dir = resolve(folder)
  const pkg = basename(dir)
  if (!slug.test(pkg)) throw Error("Invalid package name")
  const area = basename(dirname(dir))
  if (grant === checkoutGrant && (!["examples", "skills"].includes(area) || dirname(dirname(dir)) !== process.cwd()))
    throw Error("Expected a checkout skill")
  const entry = join(dir, "tools/index.ts")
  const definition: Package = (await import(pathToFileURL(entry).href)).default
  const bundle = await Bun.build({
    entrypoints: ["voss:entry"],
    format: "iife",
    target: "browser",
    plugins: [
      {
        name: "entry",
        setup(build) {
          build.onResolve({ filter: /^@voss\/tools$/ }, () => ({ path: contractFile }))
          build.onResolve({ filter: /^voss:entry$/ }, () => ({ path: "entry", namespace: "voss" }))
          build.onLoad({ filter: /.*/, namespace: "voss" }, () => ({
            contents: `import skill from ${JSON.stringify(entry)}\nglobalThis.__skill = skill`,
            loader: "js",
          }))
        },
      },
    ],
  })
  if (!bundle.success) throw new AggregateError(bundle.logs, "Tool build failed")
  if (bundle.outputs.length !== 1) throw Error("Expected one self-contained tool bundle")
  const code = await bundle.outputs[0]!.text()
  check(definition.tools)
  const tools = Object.fromEntries(Object.entries(definition.tools).map(([name, { spec }]) => [name, spec]))
  const manifest = JSON.stringify({ format: 1, tools, babas: definition.babas, code })
  const digest = createHash("sha256").update(manifest).digest("hex")
  const out = join(dir, "dist")
  await mkdir(out, { recursive: true })
  await writeFile(join(out, "tools.json"), manifest)
  if (grant) {
    const grants = join(grant.grants, grant.scope, area)
    await mkdir(grants, { recursive: true })
    for (const suffix of ["", ...capabilities.map((c) => "." + c)])
      await writeFile(join(grants, pkg + suffix + ".sha256"), digest + "\n")
  }
  console.log("Built tools", pkg, digest)
}

// The tools of this repository, with the sources each package may read.
const approved: Record<string, Capability[]> = {
  "examples/repository": [],
  "examples/diagnostics": ["audit", "retention", "threads", "notes"],
}
if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args[0] === "--grant") {
    const [, data, scope, folder, ...capabilities] = args
    if (!data || !scope || !slug.test(scope) || !folder || capabilities.some((c) => c !== "command" && c !== "origins"))
      throw Error("Expected --grant <data directory> <project> <package folder> [command] [origins]")
    await buildTools(folder, { grants: join(resolve(data), "grants"), scope }, capabilities as Capability[])
  } else {
    const grant = args[0] === "--checkout" ? checkoutGrant : undefined
    if (grant) args.shift()
    if (!args.length)
      for (const [folder, capabilities] of Object.entries(approved))
        await buildTools(folder, checkoutGrant, capabilities)
    for (const folder of args) await buildTools(folder, grant)
  }
}
