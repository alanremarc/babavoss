// Clean-slate skill + surface scaffolding and safe removal for `baba new` and the shell's `create_surface` /
// `delete_surface` actions. Scaffolds a skill directory (`.agents/skills/<name>/` or `~/.agents/skills/<name>/` with
// `global: true`) containing `SKILL.md` and a clean-slate standalone surface package under `surface/`. Deleting removes
// only project-local skill or legacy `.baba/surfaces/<name>/` directories — never global user skills or external paths.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve, sep } from "node:path"
import { MANIFEST_FILE, SKILL_ROOTS, SKILL_SURFACE_SUBDIR } from "../../core/manifest.ts"
import { NAME, RESERVED, SURFACES_DIR } from "../../core/provision.ts"

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

const displayTitle = (name: string) =>
  name
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ")

const isInside = (root: string, target: string): boolean => resolve(target).startsWith(resolve(root) + sep)

/** Validates a surface name against kebab-case and reserved shell path rules; returns a refusal reason or undefined. */
export function validateSurfaceName(name: string): string | undefined {
  if (!name || !NAME.test(name) || RESERVED.includes(name)) {
    return `a surface's name must be lowercase kebab-case (e.g. review-queue), and not ${RESERVED.join(", ")}`
  }

  return undefined
}

export type ScaffoldOptions = {
  /** Scaffold into `~/.agents/skills/<name>/` instead of `<projectRoot>/.agents/skills/<name>/`. */
  global?: boolean
  /** Override home directory when `global: true` (used by specs). */
  home?: string
  /** Explicit `babavoss` dependency specifier to write into `surface/package.json`. */
  babavossSpec?: string
}

/**
 * Scaffolds a skill directory (`.agents/skills/<name>/` or `~/.agents/skills/<name>/`) containing `SKILL.md` (if not
 * already present) and a clean-slate standalone surface package in `surface/`.
 */
export function createCleanSurface(
  projectRoot: string,
  name: string,
  description = "",
  options: ScaffoldOptions = {}
): { dir: string; skillDir: string; description: string } {
  const clean = name.trim()
  const invalid = validateSurfaceName(clean)

  if (invalid) throw new Error(invalid)

  const baseRoot = options.global ? join(options.home ?? homedir(), ".agents", "skills") : join(projectRoot, ".agents", "skills")
  const skillDir = join(baseRoot, clean)
  const dir = join(skillDir, SKILL_SURFACE_SUBDIR)

  if (existsSync(dir)) throw new Error(`surface "${clean}" already exists at ${dir}`)

  const title = displayTitle(clean)
  const desc = description.trim() || `${title} surface. Use when working with ${title.toLowerCase()}.`
  const openHint = options.global ? `~/.agents/skills/${clean}/${SKILL_SURFACE_SUBDIR}` : `.agents/skills/${clean}/${SKILL_SURFACE_SUBDIR}`

  mkdirSync(join(dir, "src"), { recursive: true })
  mkdirSync(join(dir, "ui"), { recursive: true })
  mkdirSync(join(dir, "spec"), { recursive: true })

  const skillMd = join(skillDir, "SKILL.md")

  if (!existsSync(skillMd)) {
    writeFileSync(
      skillMd,
      `---\n` +
        `name: ${clean}\n` +
        `description: ${desc}\n` +
        `---\n\n` +
        `# ${title}\n\n` +
        `Open this skill's live Baba Voss surface:\n\n` +
        `\`\`\`bash\n` +
        `baba open ${clean}\n` +
        `\`\`\`\n\n` +
        `Or directly by path:\n\n` +
        `\`\`\`bash\n` +
        `bunx babavoss open ${openHint}\n` +
        `\`\`\`\n`
    )
  }

  writeFileSync(
    join(dir, "package.json"),
    json({
      name: clean,
      version: "0.1.0",
      private: true,
      type: "module",
      ...(options.babavossSpec && { dependencies: { babavoss: options.babavossSpec } }),
      baba: {
        description: desc,
        icon: "box",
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

  return { dir, skillDir, description: desc }
}

/**
 * Deletes a project-local skill surface (`.agents/skills/<name>/` or `.claude/skills/<name>/`) or legacy
 * `baba.json` / `.baba/surfaces/<name>/` entry. Never deletes global `~/.agents/skills/` or external directories.
 */
export function deleteProjectSurface(projectRoot: string, name: string): { removedFiles: boolean } {
  const clean = name.trim()

  if (!clean || RESERVED.includes(clean)) throw new Error(`cannot delete reserved surface "${clean}"`)

  let removedFiles = false

  for (const sub of SKILL_ROOTS) {
    const skillsBase = join(projectRoot, sub)
    const skillDir = join(skillsBase, clean)

    if (isInside(skillsBase, skillDir) && existsSync(join(skillDir, SKILL_SURFACE_SUBDIR))) {
      rmSync(skillDir, { recursive: true, force: true })
      removedFiles = true
    }
  }

  // Legacy baba.json / .baba/surfaces/<name> support.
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

  const legacyBase = join(projectRoot, ".baba", SURFACES_DIR)
  const legacyDir = declaredSource ? resolve(projectRoot, declaredSource) : join(legacyBase, clean)

  if (isInside(legacyBase, legacyDir) && existsSync(legacyDir)) {
    rmSync(legacyDir, { recursive: true, force: true })
    removedFiles = true
  }

  return { removedFiles }
}
