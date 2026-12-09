// Clean-slate surface scaffolding and safe removal for the shell's own `create_surface` and `delete_surface` actions.
// Creates a minimal empty placeholder standalone surface package in `.baba/surfaces/<name>/` and registers it in root
// `baba.json`; deleting removes it from `baba.json` and deletes local `.baba/surfaces/<name>/` files while leaving any
// external path outside `.baba/surfaces/` untouched.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve, sep } from "node:path"
import { MANIFEST_FILE } from "../../core/manifest.ts"
import { NAME, RESERVED, SURFACES_DIR } from "../../core/provision.ts"

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

const displayTitle = (name: string) =>
  name
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ")

const isInsideLocalSurfaces = (projectRoot: string, dir: string): boolean => {
  const localRoot = resolve(projectRoot, ".baba", SURFACES_DIR)

  return resolve(dir).startsWith(localRoot + sep)
}

/** Validates a surface name against kebab-case and reserved shell path rules; returns a refusal reason or undefined. */
export function validateSurfaceName(name: string): string | undefined {
  if (!name || !NAME.test(name) || RESERVED.includes(name)) {
    return `a surface's name must be lowercase kebab-case (e.g. review-queue), and not ${RESERVED.join(", ")}`
  }

  return undefined
}

/**
 * Scaffolds an empty, clean-slate placeholder surface package at `.baba/surfaces/<name>/` and registers it in root
 * `baba.json`.
 */
export function createCleanSurface(projectRoot: string, name: string, description = ""): { dir: string; description: string } {
  const clean = name.trim()
  const invalid = validateSurfaceName(clean)

  if (invalid) throw new Error(invalid)

  const surfacesDir = join(projectRoot, ".baba", SURFACES_DIR)
  const dir = join(surfacesDir, clean)

  if (existsSync(dir)) throw new Error(`surface "${clean}" already exists at .baba/${SURFACES_DIR}/${clean}`)

  const manifestPath = join(projectRoot, MANIFEST_FILE)
  let manifest: Record<string, unknown> = {}

  if (existsSync(manifestPath)) {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>
    const existing = (manifest.surfaces ?? {}) as Record<string, unknown>

    if (clean in existing) throw new Error(`surface "${clean}" is already declared in ${MANIFEST_FILE}`)
  }

  const title = displayTitle(clean)
  const desc = description.trim() || `${title} surface. Use when working with ${title.toLowerCase()}.`

  mkdirSync(join(dir, "src"), { recursive: true })
  mkdirSync(join(dir, "ui"), { recursive: true })
  mkdirSync(join(dir, "spec"), { recursive: true })

  writeFileSync(
    join(dir, "package.json"),
    json({
      name: clean,
      version: "0.1.0",
      private: true,
      type: "module",
      baba: {
        description: desc,
        serve: "bun src/serve.ts",
      },
    })
  )

  writeFileSync(
    join(dir, "src/surface.ts"),
    `// ${title}: clean-slate surface ready to author.\n` +
      `import { surface, view } from "babavoss/core/index.ts"\n\n` +
      `export type Model = Record<string, never>\n` +
      `type Event = { kind: "none" }\n\n` +
      `const pages = view<Model, never>([], {\n` +
      `  "/": () => ({\n` +
      `    title: ${JSON.stringify(title)},\n` +
      `  }),\n` +
      `})\n\n` +
      `export default surface<Model, Event, never>({\n` +
      `  description: ${JSON.stringify(desc)},\n` +
      `  init: () => ({}),\n` +
      `  update: (m, message) => (message.kind === "call" ? pages.update(m, message) : { model: m }),\n` +
      `  view: pages.view,\n` +
      `  run: async () => {},\n` +
      `  failed: () => ({ kind: "none" }),\n` +
      `})\n`
  )

  writeFileSync(
    join(dir, "src/serve.ts"),
    `// Standalone process entry point for this surface package.\n` +
      `import { serveSurface } from "babavoss/core/index.ts"\n` +
      `import page from "./surface.ts"\n\n` +
      `await serveSurface(page, { ui: new URL("../ui", import.meta.url) })\n`
  )

  writeFileSync(
    join(dir, "ui/index.tsx"),
    `// ${title} UI: clean-slate placeholder ready to compose with Baba Voss 2-layer layouts.\n` +
      `import { BoxIcon } from "lucide-react"\n` +
      `import { Content, Frame, Header } from "babavoss/kit/index.ts"\n` +
      `import { useTab } from "babavoss/shell/ui/index.tsx"\n\n` +
      `export const icon = <BoxIcon aria-hidden />\n\n` +
      `export default function Page() {\n` +
      `  const { address } = useTab()\n\n` +
      `  return (\n` +
      `    <Frame.Sheet headerLabel=${JSON.stringify(title)} headerNav={<Header.Title>${title}</Header.Title>} headerTools={<Header.Copy uri={address} />}>\n` +
      `      <Content.Empty>Clean slate — ready to author in Edit Mode.</Content.Empty>\n` +
      `    </Frame.Sheet>\n` +
      `  )\n` +
      `}\n`
  )

  writeFileSync(
    join(dir, "spec/surface.spec.ts"),
    `// Stories for ${title}.\n` +
      `import { expect, test } from "bun:test"\n` +
      `import { story } from "babavoss/core/index.ts"\n` +
      `import page from "../src/surface.ts"\n\n` +
      `test("opens with its title", () => {\n` +
      `  const { agent } = story(page)\n\n` +
      `  expect(agent.sees("/")).toEqual({ title: ${JSON.stringify(title)} })\n` +
      `})\n`
  )

  const currentSurfaces =
    manifest.surfaces && typeof manifest.surfaces === "object" && !Array.isArray(manifest.surfaces)
      ? ({ ...(manifest.surfaces as Record<string, unknown>) } as Record<string, unknown>)
      : {}

  currentSurfaces[clean] = `./.baba/${SURFACES_DIR}/${clean}`
  writeFileSync(manifestPath, json({ ...manifest, surfaces: currentSurfaces }))

  return { dir, description: desc }
}

/** Unregisters `<name>` from `baba.json` and deletes `.baba/surfaces/<name>/` if it lives inside the project. */
export function deleteProjectSurface(projectRoot: string, name: string): { removedFiles: boolean } {
  const clean = name.trim()

  if (!clean || RESERVED.includes(clean)) throw new Error(`cannot delete reserved surface "${clean}"`)

  const manifestPath = join(projectRoot, MANIFEST_FILE)
  let declaredSource: string | undefined

  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>

    if (manifest.surfaces && typeof manifest.surfaces === "object" && !Array.isArray(manifest.surfaces)) {
      const next = { ...(manifest.surfaces as Record<string, unknown>) }
      const spec = next[clean]

      if (typeof spec === "string") declaredSource = spec
      else if (spec && typeof spec === "object" && typeof (spec as { source?: unknown }).source === "string") {
        declaredSource = (spec as { source: string }).source
      }
      if (clean in next) {
        delete next[clean]
        writeFileSync(manifestPath, json({ ...manifest, surfaces: next }))
      }
    }
  }

  const localDir = join(projectRoot, ".baba", SURFACES_DIR, clean)
  const targetDir = declaredSource ? resolve(projectRoot, declaredSource) : localDir
  let removedFiles = false

  if (isInsideLocalSurfaces(projectRoot, targetDir) && existsSync(targetDir)) {
    rmSync(targetDir, { recursive: true, force: true })
    removedFiles = true
  }

  if (!declaredSource && !removedFiles) throw new Error(`unknown surface "${clean}"`)

  return { removedFiles }
}
