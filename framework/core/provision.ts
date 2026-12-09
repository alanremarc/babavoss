// Project discovery, scaffolding, and skill syncing for a .baba/ directory. A project's surfaces live in
// .baba/surfaces/NAME/ and are discovered dynamically at runtime (no generated .root/ directory). Running `baba sync`
// (invoked automatically by `postinstall`) copies the installed babavoss package's skill folder into both
// .claude/skills/baba/ and .agents/skills/baba/ so every harness sees the skill matching this project's exact version.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { CONFIG_FILE } from "./config.ts"

export const SURFACES_DIR = "surfaces"
export const NAME = /^[a-z][a-z0-9-]*$/
/**
 * Names a surface cannot take: the shell's, which is the word; those of the surfaces that come with it; and the shell's
 * own paths, which /NAME, a tab's address by its surface's name, would stand on.
 */
export const RESERVED = ["baba", "settings", "tabs", "activity"]

/** Where a .baba/ keeps what its sessions write, ignored by git. */
export const STATE_DIR = ".state"

/** Project-local skill folders kept in sync with the installed `babavoss` package. */
export const SKILL_DIRS = [".claude/skills/baba", ".agents/skills/baba"] as const

/** The package's skill directory (`SKILL.md` and `references/`). */
const SKILL_DIR = fileURLToPath(new URL("../../skill", import.meta.url))

/** The surfaces in a .baba/ directory, by name: each directory under surfaces/ that holds src/surface.ts. */
export function surfaces(baba: string): string[] {
  const dir = join(baba, SURFACES_DIR)

  return (existsSync(dir) ? readdirSync(dir).sort() : []).filter((name) => NAME.test(name) && !RESERVED.includes(name) && existsSync(join(dir, name, "src/surface.ts")))
}

const TSCONFIG = {
  compilerOptions: {
    lib: ["ESNext", "DOM", "DOM.Iterable"],
    target: "ESNext",
    module: "Preserve",
    moduleDetection: "force",
    allowImportingTsExtensions: true,
    verbatimModuleSyntax: true,
    erasableSyntaxOnly: true,
    noEmit: true,
    types: ["bun"],
    strict: true,
    skipLibCheck: true,
    noUncheckedIndexedAccess: true,
    jsx: "react-jsx",
    paths: { "@/*": ["./*"] },
  },
  include: [SURFACES_DIR, CONFIG_FILE, "node_modules/babavoss/framework/shell/ui/css.d.ts"],
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

/** Writes `text` to `file` where it differs, and answers whether it did. */
export const written = (file: string, text: string): boolean => {
  if (existsSync(file) && readFileSync(file, "utf8") === text) return false
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)

  return true
}

/** Ensures `.baba/tsconfig.json` exists with `@/*` path mapping; returns paths written. */
export function scaffold(baba: string): string[] {
  const done: string[] = []
  const tsconfig = join(baba, "tsconfig.json")

  if (!existsSync(tsconfig)) {
    written(tsconfig, json(TSCONFIG))
    done.push(tsconfig)
  } else {
    try {
      const mine = JSON.parse(readFileSync(tsconfig, "utf8")) as { compilerOptions?: { paths?: Record<string, string[]> } }

      if (!mine.compilerOptions?.paths?.["@/*"]) {
        mine.compilerOptions = { ...mine.compilerOptions, paths: { ...mine.compilerOptions?.paths, "@/*": ["./*"] } }
        written(tsconfig, json(mine))
        done.push(tsconfig)
      }
    } catch {}
  }

  return done
}

/** Where the person's own settings are kept, for every project: in their home's .baba/. */
export const settingsAt = (home: string = homedir()) => join(home, ".baba", "settings.json")

/** Moves settings from an older `~/.babavoss/settings.json` to `~/.baba/settings.json` once. */
export function adoptHome(home: string = homedir()) {
  const older = join(home, ".babavoss")
  const to = settingsAt(home)

  try {
    if (existsSync(join(older, "settings.json")) && !existsSync(to)) {
      mkdirSync(dirname(to), { recursive: true })
      renameSync(join(older, "settings.json"), to)
    }
    if (existsSync(older) && !readdirSync(older).length) rmdirSync(older)
  } catch {}
}

/** The state folder of `baba`, `.baba/.state`, migrating a legacy sibling `.babavoss/` once if present. */
export function stateOf(baba: string): string {
  const state = join(baba, STATE_DIR)
  const older = join(dirname(baba), ".babavoss")

  try {
    if (!existsSync(state) && existsSync(older)) {
      if (dirname(baba) === realpathSync(homedir())) adoptHome(dirname(baba))
      if (existsSync(older)) renameSync(older, state)
    }
  } catch {}

  return state
}

/** The state folder of `baba`, created and ignored by git regardless of the project's own `.gitignore`. */
export function stateMade(baba: string): string {
  const state = stateOf(baba)
  const ignore = join(state, ".gitignore")

  mkdirSync(state, { recursive: true })
  if (!existsSync(ignore)) writeFileSync(ignore, "*\n")

  return state
}

/** The .baba/ directory of `from`: itself or the nearest in it or above; undefined where there is none. */
export function findBaba(from: string): string | undefined {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    const baba = basename(dir) === ".baba" ? dir : join(dir, ".baba")

    if (existsSync(join(baba, "package.json"))) return baba
    if (dir === dirname(dir)) return undefined
  }
}

const isBabaSkill = (file: string): boolean => !existsSync(file) || /^name:\s*baba\s*$/m.test(readFileSync(file, "utf8"))

/** Every file shipped under `skill/`, relative to it, with `SKILL.md` first. */
function skillFiles(dir = SKILL_DIR, prefix = ""): string[] {
  const out: string[] = []

  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name

    if (entry.isDirectory()) out.push(...skillFiles(join(dir, entry.name), rel))
    else if (entry.isFile()) out.push(rel)
  }

  return out.sort((a, b) => (a === "SKILL.md" ? -1 : b === "SKILL.md" ? 1 : a.localeCompare(b)))
}

/**
 * Copies the package's `skill/` directory into `.claude/skills/baba` and `.agents/skills/baba` in `project`,
 * writing only files that differ. Refuses if an existing `SKILL.md` at either target is not baba's.
 */
export function syncSkills(project: string): string[] {
  const files = skillFiles()
  const changed: string[] = []

  for (const skill of SKILL_DIRS) {
    const entry = join(project, skill, "SKILL.md")

    if (!isBabaSkill(entry)) throw new Error(`${skill}/SKILL.md is not baba's: left as it is`)
    for (const rel of files) {
      if (written(join(project, skill, rel), readFileSync(join(SKILL_DIR, rel), "utf8"))) changed.push(`${skill}/${rel}`)
    }
  }

  return changed
}

/** Ensures `.baba/node_modules/.bin/baba` exists for hand-linked checkouts where `bun install` did not link package bins. */
function ensureBin(baba: string) {
  try {
    const script = join(baba, "node_modules/babavoss/bin/baba.ts")
    const bin = join(baba, "node_modules/.bin")
    const link = join(bin, "baba")

    if (!existsSync(script) || existsSync(link)) return
    mkdirSync(bin, { recursive: true })
    if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(link)
    symlinkSync("../babavoss/bin/baba.ts", link)
  } catch {}
}

/** Syncs `.baba/` with the installed package: ensures `tsconfig.json`, project skills, and `.bin/baba`. */
export function sync(baba: string): { written: string[] } {
  const root = dirname(baba)
  const done: string[] = []

  done.push(...scaffold(baba).map((path) => relative(root, path)))
  done.push(...syncSkills(root))
  ensureBin(baba)

  return { written: done }
}
