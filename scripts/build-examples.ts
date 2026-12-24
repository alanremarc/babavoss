// Builds the skills in examples/ into a dist root: program.ts into one program.js, ui/ into screen/, and the avatar beside them

import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, extname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { compile, optimize } from "@tailwindcss/node"
import { Scanner } from "@tailwindcss/oxide"

const EXAMPLES = resolve(import.meta.dir, "..", "examples")

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  )

/** One self-contained script. The daemon runs it as a script and not as a module, and so does the page of a screen. */
async function bundle(entry: string, outfile: string): Promise<string[]> {
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
    metafile: true,
    throw: true,
  })
  const [output, ...rest] = result.outputs

  if (!output || rest.length > 0) {
    throw new Error(`${entry} must build into one file, and it built into ${result.outputs.length}`)
  }
  await writeFile(outfile, await output.text())

  return Object.keys(result.metafile?.inputs ?? {}).map((file) => resolve(file))
}

/** Compiles a Tailwind sheet with the classes found in the given sources. */
async function compileStyles(sheet: string, sources: readonly string[], outfile: string): Promise<void> {
  const compiler = await compile(await readFile(sheet, "utf8"), { base: dirname(sheet), onDependency: () => {} })
  const candidates = new Scanner({}).scanFiles(
    await Promise.all(sources.map(async (file) => ({ content: await readFile(file, "utf8"), extension: extname(file).slice(1) }))),
  )

  await writeFile(outfile, optimize(compiler.build(candidates), { minify: true }).code)
}

/**
 * Builds one skill into `<outDir>/<name>/`. It is built beside its place and then moved in, so that a daemon that watches
 * the folder never loads half a file. The program goes last: when it changes, everything it belongs to is there.
 */
export async function buildSkill(skillDir: string, name: string, outDir: string): Promise<string> {
  const target = join(outDir, name)

  await mkdir(target, { recursive: true })
  const staged = await mkdtemp(join(outDir, `.${name}-`))

  try {
    await bundle(join(skillDir, "program.ts"), join(staged, "program.js"))

    const ui = join(skillDir, "ui")
    const screen = join(staged, "screen")

    if (await exists(ui)) {
      await mkdir(screen)
      const inputs = await bundle(join(ui, "index.tsx"), join(screen, "ui.js"))

      await compileStyles(join(ui, "styles.css"), inputs.filter((file) => file.startsWith(ui)), join(screen, "styles.css"))
      await copyFile(join(ui, "index.html"), join(screen, "index.html"))
    }
    if (await exists(join(target, "screen"))) {
      await rename(join(target, "screen"), join(staged, "last-screen"))
    }
    if (await exists(screen)) {
      await rename(screen, join(target, "screen"))
    }
    if (await exists(join(skillDir, "avatar.svg"))) {
      await copyFile(join(skillDir, "avatar.svg"), join(target, "avatar.svg"))
    }
    await rename(join(staged, "program.js"), join(target, "program.js"))
  } finally {
    await rm(staged, { recursive: true, force: true })
  }

  return target
}

/** Builds every folder of examples/ that has a program. */
export async function buildExamples(outDir: string): Promise<string[]> {
  const built: string[] = []

  for (const entry of await readdir(EXAMPLES, { withFileTypes: true })) {
    const skillDir = join(EXAMPLES, entry.name)

    if (entry.isDirectory() && (await exists(join(skillDir, "program.ts")))) {
      built.push(await buildSkill(skillDir, entry.name, outDir))
    }
  }

  return built
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { out: { type: "string" } } })
  const outDir = resolve(values.out || process.env.BABAVOSS_DIST || join(homedir(), ".babavoss", "dist"))

  for (const target of await buildExamples(outDir)) {
    console.log(`built ${target}`)
  }
}
