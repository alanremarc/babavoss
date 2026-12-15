// Git's view of the project, read and never written: a base resolved, the commits of a range, the files and texts of a
// commit or of the working tree, and the patch between two. The working tree is named by "" and read from disk, so no
// object, index or lock is ever written into the repository. A spec hands a stand-in of this port.
import { spawnSync } from "node:child_process"
import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { LOG_FORMAT, logged, type Commit } from "./git.ts"

/** The working tree, where a commit or tree would be named. */
export const WORKTREE = ""

export type Git = {
  /** The branch this repository's work leaves from: origin's HEAD, else main or master. */
  trunk(): string
  /** A base resolved, or undefined where git knows none: a branch means where HEAD left it (their merge base); a tag, commit or tree is itself. */
  based(base: string): { tree: string; said: string; commit?: string } | undefined
  /** The commits `to` holds and `base` does not, newest first; a commit whose patch `base` already holds left out. */
  commits(base: string, to: string): Commit[]
  /** Every file of a commit or tree, or of the working tree (tracked and untracked, ignored left out), with its size. */
  files(at: string): { path: string; size: number }[]
  /** The text of each of these files, by path, at a commit or tree, or in the working tree. */
  texts(at: string, paths: string[]): Record<string, string>
  /** The unified diff from a commit or tree to another, or to the working tree, of these paths alone where given. */
  diff(from: string, to: string, paths?: string[]): string
  /** Calls `changed` each time the working tree is seen to change (a file edited, added, removed or committed), until `signal` aborts. */
  watch(changed: () => void, signal: AbortSignal): Promise<void>
}

/** How often the working tree is looked at, in ms: git's status is cheap, and a watch over every directory is not. */
const EVERY_MS = 1500

/** Past this size a new file is told without its text: the map says it was added, the page shows it. */
const MOST = 512 * 1024

/** The patch git would print for a file not yet tracked: every line added. */
const untracked = (path: string, text: string) => {
  const head = `diff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}\n`

  if (!text) return head
  if (text.includes("\0")) return `diff --git a/${path} b/${path}\nnew file mode 100644\nBinary files /dev/null and b/${path} differ\n`

  const lines = text.replace(/\n$/, "").split("\n")

  return `${head}@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join("\n")}\n`
}

/** The port over the repository at `root`. */
export const repo = (root: string): Git => {
  const run = (args: string[], input?: string) =>
    spawnSync("git", ["--no-optional-locks", "-c", "core.quotepath=off", ...args], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      ...(input !== undefined && { input }),
    })
  const git = (args: string[]) => run(args).stdout?.trim() ?? ""
  const read = (path: string) => {
    try {
      return readFileSync(join(root, path), "utf8")
    } catch {
      return undefined
    }
  }
  const others = () => git(["ls-files", "-z", "--others", "--exclude-standard"]).split("\0").filter(Boolean)
  const PRINT = ["--no-color", "--no-ext-diff", "-M", "--src-prefix=a/", "--dst-prefix=b/"]
  /** A short signature of the working tree's state: HEAD, what git's status lists, and each listed file's size and time. */
  const stamp = () => {
    const status = run(["status", "--porcelain=v1", "-z", "-uall"]).stdout ?? ""
    const sizes = status
      .split("\0")
      .filter(Boolean)
      .map((line) => {
        try {
          const it = statSync(join(root, line.slice(3)))

          return `${it.size}:${it.mtimeMs}`
        } catch {
          return "-"
        }
      })

    return `${git(["rev-parse", "HEAD"])}\n${status}\n${sizes.join(",")}`
  }

  return {
    trunk: () => {
      const origin = git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])

      return origin || ["main", "master"].find((name) => git(["rev-parse", "--verify", "--quiet", `refs/heads/${name}`])) || "main"
    },
    // A base resolves as review's does, in skills/review/surface/src/port.ts: a branch from where HEAD left it, else a tag,
    // commit or tree as it is, said alike. The surfaces share no code, so both must change together, or the map and the
    // review of one `base=` read two different changes.
    based: (base) => {
      const branch = ["refs/heads/", "refs/remotes/"].some((prefix) => git(["rev-parse", "--verify", "--quiet", `${prefix}${base}`]))
      const from = branch ? git(["merge-base", "HEAD", base]) : base
      const tree = from ? git(["rev-parse", "--verify", "--quiet", `${from}^{tree}`]) : ""
      const commit = from ? git(["rev-parse", "--verify", "--quiet", `${from}^{commit}`]) : ""

      if (!tree) return undefined

      return {
        tree,
        said: branch ? `where HEAD left ${base}, ${from.slice(0, 7)}` : commit ? `commit ${commit.slice(0, 7)}` : `tree ${tree.slice(0, 7)}`,
        ...(commit && { commit }),
      }
    },
    commits: (base, to) => logged(git(["log", "--no-color", "--cherry-pick", "--right-only", "--shortstat", `--format=${LOG_FORMAT}`, `${base}...${to}`])),
    files: (at) => {
      if (at !== WORKTREE) {
        return git(["ls-tree", "-r", "-l", "-z", at])
          .split("\0")
          .flatMap((line) => {
            const it = /^100\d{3} blob \S+\s+(\d+)\t(.+)$/.exec(line)

            return it ? [{ path: it[2]!, size: Number(it[1]) }] : []
          })
      }

      return git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"])
        .split("\0")
        .filter(Boolean)
        .flatMap((path) => {
          try {
            const it = statSync(join(root, path))

            return it.isFile() ? [{ path, size: it.size }] : []
          } catch {
            return []
          }
        })
    },
    texts: (at, paths) => {
      if (at === WORKTREE) return Object.fromEntries(paths.flatMap((path) => (read(path) === undefined ? [] : [[path, read(path)!]])))

      // Its twin, which must parse `git cat-file --batch` alike, is in skills/review/surface/src/port.ts.
      const out = spawnSync("git", ["cat-file", "--batch"], { cwd: root, input: paths.map((path) => `${at}:${path}\n`).join(""), maxBuffer: 256 * 1024 * 1024 }).stdout
      const texts: Record<string, string> = {}
      let i = 0

      // Each answer is a header line, `SHA blob SIZE` (or `NAME missing`), then that many bytes and a newline.
      for (const path of paths) {
        const end = out.indexOf(10, i)
        const size = Number(/ blob (\d+)$/.exec(out.subarray(i, end).toString())?.[1] ?? -1)

        if (end < 0) break
        if (size < 0) {
          i = end + 1
          continue
        }
        texts[path] = out.subarray(end + 1, end + 1 + size).toString("utf8")
        i = end + 1 + size + 1
      }

      return texts
    },
    diff: (from, to, paths) => {
      const only = paths ? ["--", ...paths] : []

      if (to !== WORKTREE) return git(["diff", ...PRINT, from, to, ...only])

      // To the working tree: git's diff of what it tracks, and each file it does not yet track, as added whole.
      const wanted = paths && new Set(paths)
      const added = others()
        .filter((path) => !wanted || wanted.has(path))
        .map((path) => {
          const text = read(path) ?? ""

          return untracked(path, text.length > MOST ? "" : text)
        })

      return [run(["diff", ...PRINT, from, ...only]).stdout ?? "", ...added].join("")
    },
    watch: (changed, signal) =>
      new Promise<void>((done) => {
        let last = stamp()
        const timer = setInterval(() => {
          const now = stamp()

          if (now === last) return
          last = now
          changed()
        }, EVERY_MS)

        signal.addEventListener("abort", () => {
          clearInterval(timer)
          done()
        })
      }),
  }
}
