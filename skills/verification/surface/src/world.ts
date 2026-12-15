// The surface's world, through two ports a spec hands stand-ins for: the repository (its case files and its working tree)
// and the store (the runs, files under the surface's project state directory, shared by every worktree and session of the
// project). Each is read whole and watched; a write is whole and atomic, so a reader never sees half a run.
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"
import { suite, type Broken, type Case, type Where } from "./cases.ts"
import type { Run } from "./runs.ts"

export type Repo = {
  /** The case files under verification/ and .local/verification/, read now. */
  read(): { cases: Case[]; broken: Broken[] }
  /** The working tree as a git tree's name: tracked and untracked files, ignored ones left out, the index and the object store untouched; empty outside git. */
  tree(): string
  /** Calls `changed` after each burst of changes under the repository, until `signal` aborts. */
  watch(changed: () => void, signal: AbortSignal): Promise<void>
}
export type Store = {
  read(): Run[]
  /** Writes a run whole. A `fresh` run is written only where its number is free: false where another took it first. */
  write(run: Run, fresh: boolean): boolean
  watch(changed: () => void, signal: AbortSignal): Promise<void>
}

/** Where case files are kept, from the repository's root. */
export const PLACES: { dir: string; where: Where }[] = [
  { dir: "verification", where: "shared" },
  { dir: join(".local", "verification"), where: "local" },
]
/** How long a burst of file events is left to end, in ms, before it is told as one change. */
const BURST_MS = 200
/** How often the tree is read where the repository cannot be watched, in ms. */
const POLL_MS = 3000

const markdown = (dir: string) => {
  try {
    return readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".md") && !/(^|\/)readme\.md$/i.test(name))
      .sort()
  } catch {
    return []
  }
}

/** Calls `changed` once a burst of events ends; `heed` picks the events that count. Until `signal` aborts. */
const watched = (dir: string, recursive: boolean, heed: (name: string) => boolean, changed: () => void, signal: AbortSignal) =>
  new Promise<void>((done) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let poll: ReturnType<typeof setInterval> | undefined
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(changed, BURST_MS)
    }
    const stop = () => {
      clearTimeout(timer)
      clearInterval(poll)
      watcher?.close()
      done()
    }
    let watcher: ReturnType<typeof watch> | undefined

    try {
      watcher = watch(dir, { recursive }, (_, name) => {
        if (name === null || heed(String(name))) later()
      })
      // A watch that fails later, as one past the system's limit does, gives way to reading at an interval.
      watcher.on("error", () => {
        watcher?.close()
        poll = setInterval(changed, POLL_MS)
      })
    } catch {
      poll = setInterval(changed, POLL_MS)
    }
    if (signal.aborted) stop()
    else signal.addEventListener("abort", stop, { once: true })
  })

/** The port over the repository at `root`. */
export const repo = (root: string): Repo => {
  const git = (args: string[], env: Record<string, string> = {}) =>
    spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } })

  return {
    read: () =>
      suite(
        PLACES.flatMap(({ dir, where }) =>
          markdown(join(root, dir)).map((name) => ({ path: join(dir, name), where, text: readFileSync(join(root, dir, name), "utf8") })),
        ),
      ),
    tree: () => {
      const paths = git(["rev-parse", "--git-path", "index", "--git-path", "objects"])
      const [index, objects] = paths.stdout.trim().split("\n")

      if (paths.status !== 0 || !index || !objects) return ""

      // A copy of the index, so what git already knows of each file's stat is used and the index itself is never touched;
      // and an object directory of its own, the repository's as an alternate, so the blobs of files not yet committed (a
      // fresh .env among them) and the tree are written there and thrown away: the repository's objects are only read.
      // Only the tree's name is kept, to be compared; the tree object itself is never needed again.
      const scratch = mkdtempSync(join(tmpdir(), "verification-tree-"))
      const copy = join(scratch, "index")
      const real = resolve(root, index)
      const env = { GIT_INDEX_FILE: copy, GIT_OBJECT_DIRECTORY: join(scratch, "objects"), GIT_ALTERNATE_OBJECT_DIRECTORIES: resolve(root, objects) }

      try {
        mkdirSync(env.GIT_OBJECT_DIRECTORY)
        if (existsSync(real)) copyFileSync(real, copy)
        if (git(["add", "-A"], env).status !== 0) return ""

        const tree = git(["write-tree"], env)

        return tree.status === 0 ? tree.stdout.trim() : ""
      } finally {
        rmSync(scratch, { recursive: true, force: true })
      }
    },
    // Git's own directory and installed packages move on their own; the tree is the files beside them.
    watch: (changed, signal) => watched(root, true, (name) => !name.split(sep).some((part) => part === ".git" || part === "node_modules"), changed, signal),
  }
}

/** The port over runs kept as `<n>.json` in `dir`. */
export const store = (dir: string): Store => {
  const file = (n: number) => join(dir, `${n}.json`)

  return {
    read: () => {
      try {
        return readdirSync(dir)
          .filter((name) => /^\d+\.json$/.test(name))
          .flatMap((name) => {
            try {
              return [JSON.parse(readFileSync(join(dir, name), "utf8")) as Run]
            } catch {
              return []
            }
          })
          .sort((a, b) => a.n - b.n)
      } catch {
        return []
      }
    },
    write: (run, isFresh) => {
      // A name of this write alone: two writers of one run never share a temporary file, so neither tears the other's.
      const temporary = join(dir, `.${run.n}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`)

      mkdirSync(dir, { recursive: true })
      writeFileSync(temporary, `${JSON.stringify(run, null, 2)}\n`)
      if (!isFresh) {
        renameSync(temporary, file(run.n))

        return true
      }
      // A link fails where the name is taken: the run is created whole, and only once.
      try {
        linkSync(temporary, file(run.n))

        return true
      } catch {
        return false
      } finally {
        rmSync(temporary, { force: true })
      }
    },
    watch: (changed, signal) => {
      mkdirSync(dir, { recursive: true })

      return watched(dir, false, (name) => name.endsWith(".json"), changed, signal)
    },
  }
}

/** A store that keeps runs in memory: a spec's, and the one a surface uses outside a session, where nothing outlives it. */
export const memory = (start: Run[] = []): Store => {
  const runs = new Map(start.map((run) => [run.n, structuredClone(run)]))

  return {
    read: () => [...runs.values()].map((run) => structuredClone(run)).sort((a, b) => a.n - b.n),
    write: (run, isFresh) => {
      if (isFresh && runs.has(run.n)) return false
      runs.set(run.n, structuredClone(run))

      return true
    },
    watch: (_, signal) => new Promise<void>((done) => (signal.aborted ? done() : signal.addEventListener("abort", () => done(), { once: true }))),
  }
}
