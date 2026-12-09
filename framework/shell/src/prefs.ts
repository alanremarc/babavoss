// Project-level UI preferences shared across a repository's main checkout and all of its git worktrees: sidebar widths,
// collapse states, tree fold states, and any surface UI preference keyed by string. Stored in `~/.baba/prefs/<hash>.json`
// keyed by the main worktree root (or in `<main>/.baba/.state/prefs.json` for legacy `.baba/` checkouts), so every
// worktree and session shares the same canonical cache while keeping repos git-clean. Global user shell settings stay in
// ~/.baba/settings.json.
import { existsSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { writeJsonFile } from "../../core/state/json-file.ts"
import { STATE_DIR } from "../../core/provision.ts"

export type Env = Readonly<Record<string, string | undefined>>
export type Prefs = Record<string, string>

/**
 * Resolves the main git worktree root for `projectRoot` using pure filesystem inspection (no git subprocess).
 * - In a linked worktree, `.git` is a file (`gitdir: <path>`) whose target contains `commondir` pointing to the
 *   shared `.git` directory; its parent is the main worktree root.
 * - In a submodule (`.git` file without `commondir`), bare repo (`basename(common) !== ".git"`), main checkout, or
 *   non-git directory, returns `projectRoot` unchanged.
 */
export function mainWorktree(projectRoot: string): string {
  let dir = resolve(projectRoot)

  for (;;) {
    const dotGit = join(dir, ".git")

    if (existsSync(dotGit)) {
      try {
        const stat = statSync(dotGit)

        if (stat.isDirectory()) return dir
        if (stat.isFile()) {
          const match = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf8"))

          if (!match) return resolve(projectRoot)

          const gitdir = resolve(dir, match[1]!.trim())
          const commondirFile = join(gitdir, "commondir")

          if (!existsSync(commondirFile)) return resolve(projectRoot)

          const common = resolve(gitdir, readFileSync(commondirFile, "utf8").trim())

          if (basename(common) === ".git") {
            const main = dirname(common)

            if (existsSync(main)) return main
          }

          return resolve(projectRoot)
        }
      } catch {
        return resolve(projectRoot)
      }
    }

    const parent = dirname(dir)

    if (parent === dir) return resolve(projectRoot)
    dir = parent
  }
}

/**
 * The canonical project preferences file:
 * - If given a legacy `.baba/` directory that exists, resolves to `<main-worktree>/.baba/.state/prefs.json` when main
 *   also has `.baba/`, else `<babaDir>/.state/prefs.json`.
 * - Otherwise (skill-native projects with no `.baba/`), resolves to `~/.baba/prefs/<hash(mainWorktree)>.json` (or under
 *   `BABAVOSS_HOME/prefs/` when overridden), shared across all linked git worktrees with zero files in the repo.
 * `BABAVOSS_PROJECT_PREFS` overrides the path (used by specs).
 */
export function projectPrefsFile(projectOrBabaDir: string | undefined, env: Env = process.env): string | undefined {
  if (env.BABAVOSS_PROJECT_PREFS) return env.BABAVOSS_PROJECT_PREFS
  if (!projectOrBabaDir) return undefined

  const resolved = resolve(projectOrBabaDir)

  if (basename(resolved) === ".baba" && existsSync(resolved)) {
    const localRoot = dirname(resolved)
    const mainRoot = mainWorktree(localRoot)
    const mainBaba = join(mainRoot, ".baba")
    const canonicalBaba = existsSync(mainBaba) ? mainBaba : resolved

    return join(canonicalBaba, STATE_DIR, "prefs.json")
  }

  const mainRoot = mainWorktree(resolved)
  const homeBase = env.BABAVOSS_HOME ?? join(homedir(), ".baba")

  return join(homeBase, "prefs", `${Bun.hash(mainRoot).toString(16)}.json`)
}

/** Reads the preference map tolerantly: missing or malformed JSON yields an empty object. */
export function readPrefs(file: string | undefined): Prefs {
  if (!file) return {}
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"))

    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}

    const out: Prefs = {}

    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === "string") out[k] = v
    }

    return out
  } catch {
    return {}
  }
}

/** Atomically merges `patch` into the canonical preferences file (`null` deletes a key). */
export function patchPrefs(file: string, patch: Record<string, string | null>): Prefs {
  const next: Prefs = { ...readPrefs(file) }

  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete next[k]
    else if (typeof v === "string") next[k] = v
  }
  writeJsonFile(file, next)

  return next
}
