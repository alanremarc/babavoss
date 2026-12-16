// Clean-slate skill + baba scaffolding for `baba new NAME [--global]`. Creates `.agents/skills/<name>/` (or
// `~/.agents/skills/<name>/`) containing `SKILL.md` and a minimal standalone Bun baba package under `baba/`.
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { SKILL_BABA_SUBDIR } from "../../runtime/manifest.ts"
import { NAME, RESERVED } from "../../runtime/provision.ts"

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

const displayTitle = (name: string) =>
  name
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ")

/** Validates a baba name against kebab-case and reserved shell path rules; returns a refusal reason or undefined. */
export function validateBabaName(name: string): string | undefined {
  if (!name || !NAME.test(name) || RESERVED.includes(name)) {
    return `a baba's name must be lowercase kebab-case (e.g. month-close), and not ${RESERVED.join(", ")}`
  }

  return undefined
}

export type ScaffoldOptions = {
  /** Scaffold into `~/.agents/skills/<name>/` instead of `<projectRoot>/.agents/skills/<name>/`. */
  global?: boolean
  /** Override home directory when `global: true` (used by specs). */
  home?: string
  /** Explicit `babavoss` dependency specifier to write into `baba/package.json`. */
  babavossSpec?: string
}

/** Scaffolds a minimal skill directory containing `SKILL.md` and a standalone `baba/` package. */
export function createCleanBaba(
  projectRoot: string,
  name: string,
  options: ScaffoldOptions = {}
): { dir: string; skillDir: string; name: string } {
  const clean = name.trim()
  const invalid = validateBabaName(clean)

  if (invalid) throw new Error(invalid)

  const baseRoot = options.global ? join(options.home ?? homedir(), ".agents", "skills") : join(projectRoot, ".agents", "skills")
  const skillDir = join(baseRoot, clean)
  const dir = join(skillDir, SKILL_BABA_SUBDIR)

  if (existsSync(dir)) throw new Error(`baba "${clean}" already exists at ${dir}`)

  const title = displayTitle(clean)
  const openHint = options.global ? `~/.agents/skills/${clean}/${SKILL_BABA_SUBDIR}` : `.agents/skills/${clean}/${SKILL_BABA_SUBDIR}`

  mkdirSync(join(dir, "src"), { recursive: true })
  mkdirSync(join(dir, "ui"), { recursive: true })
  mkdirSync(join(dir, "spec"), { recursive: true })

  const skillMd = join(skillDir, "SKILL.md")

  if (!existsSync(skillMd)) {
    writeFileSync(
      skillMd,
      `---\n` +
        `name: ${clean}\n` +
        `description: ${title} live baba.\n` +
        `---\n\n` +
        `# ${title}\n\n` +
        `Always run \`baba open ${clean}\` first to open this skill's live baba (or bring its tab to the front if the person already opened it):\n\n` +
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
        icon: "box",
        serve: "bun src/serve.ts",
      },
    })
  )

  writeFileSync(
    join(dir, "tsconfig.json"),
    json({
      compilerOptions: {
        lib: ["ESNext", "DOM", "DOM.Iterable"],
        target: "ESNext",
        module: "Preserve",
        moduleDetection: "force",
        allowImportingTsExtensions: true,
        verbatimModuleSyntax: true,
        erasableSyntaxOnly: true,
        noEmit: true,
        strict: true,
        skipLibCheck: true,
        jsx: "react-jsx",
      },
      include: ["src", "ui", "spec"],
    })
  )

  writeFileSync(
    join(dir, "src/baba.ts"),
    `// ${title}: minimal baba. The view is the source its page follows: an action is conceived as a control on the page,\n` +
      `// and one the page has no control for by intent is \`agentOnly: true\`.\n` +
      `import { baba, view, type Pages, type Routes } from "babavoss/core"\n\n` +
      `export type Model = Record<string, never>\n` +
      `type Event = { kind: "none" }\n\n` +
      `const routes = {\n` +
      `  "/": () => ({\n` +
      `    title: ${JSON.stringify(title)},\n` +
      `  }),\n` +
      `} satisfies Routes<Model>\n` +
      `const pages = view<Model, never>([], routes)\n\n` +
      `/** The views as the page reads them, by route: the page takes its types from here, never declares them again. */\n` +
      `export type Views = Pages<typeof routes>\n\n` +
      `export default baba<Model, Event, never>({\n` +
      `  description: ${JSON.stringify(title)},\n` +
      `  init: () => ({}),\n` +
      `  update: (m, message) => (message.kind === "call" ? pages.update(m, message) : { model: m }),\n` +
      `  view: pages.view,\n` +
      `  run: async () => {},\n` +
      `  failed: () => ({ kind: "none" }),\n` +
      `})\n`
  )

  writeFileSync(
    join(dir, "src/serve.ts"),
    `// Standalone process entry point for this baba package.\n` +
      `import { serveBaba } from "babavoss/core"\n` +
      `import page from "./baba.ts"\n\n` +
      `await serveBaba(page, { ui: new URL("../ui", import.meta.url) })\n`
  )

  writeFileSync(
    join(dir, "ui/index.tsx"),
    `// ${title} UI: minimal baba composed with Baba Voss 2-layer layouts. It follows the view: it reads only views,\n` +
      `// draws a control only for a handle the view offers (useHandle), and takes its types from src.\n` +
      `import { Content, Frame, Header, useLive, useTab } from "babavoss/ui"\n` +
      `import type { Views } from "../src/baba.ts"\n\n` +
      `export default function Page() {\n` +
      `  const { address } = useTab()\n` +
      `  const { view } = useLive<Views["/"]>("/")\n\n` +
      `  return (\n` +
      `    <Frame.Sheet headerLabel=${JSON.stringify(title)} headerNav={<Header.Title>{view?.title}</Header.Title>} headerTools={<Header.Copy uri={address} />}>\n` +
      `      <Content.Empty>Ready to compose.</Content.Empty>\n` +
      `    </Frame.Sheet>\n` +
      `  )\n` +
      `}\n`
  )

  writeFileSync(
    join(dir, "spec/baba.spec.ts"),
    `// Stories for ${title}.\n` +
      `import { expect, test } from "bun:test"\n` +
      `import { story } from "babavoss/core"\n` +
      `import page from "../src/baba.ts"\n\n` +
      `test("opens with its title", () => {\n` +
      `  const { agent } = story(page)\n\n` +
      `  expect(agent.sees("/")).toEqual({ title: ${JSON.stringify(title)} })\n` +
      `})\n`
  )

  return { dir, skillDir, name: clean }
}
