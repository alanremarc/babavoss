// The review surface's world, through one port: the review records under the project's state directory, and git's view of
// the repository's working tree. A spec hands a stand-in (spec/memory.ts); this is the real one.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { isAbsolute, join } from "node:path"
import { reviewOf, type Quote, type Review, type Touched } from "./records.ts"

/** A base resolved: its tree, and how, in words. */
export type Based = { tree: string; said: string }

export type Port = {
  /** The repository directory this session reads. */
  dir: string
  /** Where reviews are kept beyond the session; undefined where they are kept in this process alone. */
  kept: string | undefined
  load(): Review[]
  /** Writes a review whole, so a reader never sees half of it. */
  save(review: Review): void
  /** Calls `changed` after each burst of writes to the records, by this session or another, until `signal` aborts. */
  hear(changed: () => void, signal: AbortSignal): Promise<void>
  /**
   * The working tree as a git tree, ignored files left out, the index untouched; undefined outside a repository. Its objects
   * are written into the repository, where a reviewer's own `git diff` and a finding's quote read them.
   */
  tree(): Promise<string | undefined>
  /** Calls `seen` with the working tree now, and again each time it moves, until `signal` aborts; writes no object into the repository. */
  look(seen: (tree: string | undefined) => void, signal: AbortSignal): Promise<void>
  /** A base resolved to a tree: a branch means where HEAD left it (their merge base); a tag, commit or tree is itself. */
  based(base: string): Promise<Based | undefined>
  /** The files that differ between two trees, with their lines in the second. */
  touched(base: string, head: string): Promise<Touched[]>
  /** The lines of a file in a tree around a line. */
  quote(tree: string, file: string, line: number): Promise<Quote | undefined>
}

/** How long a burst of file events is left to end, in ms, before it is told as one change. */
const BURST_MS = 150
/** Lines shown on each side of a finding's line. */
const SPAN = 6

type Ran = { ok: boolean; out: string }

const git = async (dir: string, args: string[], env: Record<string, string> = {}, input?: string): Promise<Ran> => {
  const child = Bun.spawn(["git", ...args], { cwd: dir, env: { ...process.env, ...env }, stdin: input === undefined ? "ignore" : "pipe", stdout: "pipe", stderr: "ignore" })

  if (input !== undefined && child.stdin) {
    child.stdin.write(input)
    child.stdin.end()
  }

  const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited])

  return { ok: code === 0, out }
}

const lineCount = (text: string) => (text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0))

/** The files `git diff -z --numstat` and `--name-status` print, joined: status and renames from one, counts from the other. */
export function parseTouched(numstat: string, status: string): Omit<Touched, "lines">[] {
  const statuses = new Map<string, { status: Touched["status"]; from?: string }>()
  const parts = status.split("\0")

  for (let i = 0; i < parts.length; ) {
    const code = parts[i++] ?? ""

    if (!code) continue
    if (code.startsWith("R") || code.startsWith("C")) {
      const from = parts[i++] ?? ""
      const to = parts[i++] ?? ""

      statuses.set(to, code.startsWith("R") ? { status: "renamed", from } : { status: "added" })
    } else {
      const path = parts[i++] ?? ""

      statuses.set(path, { status: code === "A" ? "added" : code === "D" ? "deleted" : "modified" })
    }
  }

  const out: Omit<Touched, "lines">[] = []
  const counts = numstat.split("\0")

  for (let i = 0; i < counts.length; ) {
    const head = counts[i++] ?? ""

    if (!head) continue

    const [plus = "0", minus = "0", named = ""] = head.split("\t")
    const path = named || (i++, counts[i++] ?? "")
    const known = statuses.get(path) ?? { status: "modified" as const }
    const binary = plus === "-"

    out.push({ path, ...known, plus: binary ? 0 : Number(plus), minus: binary ? 0 : Number(minus), ...(binary && { binary: true as const }) })
  }

  return out.sort((a, b) => a.path.localeCompare(b.path))
}

/** The blobs of several paths in a tree, read in one pass of `git cat-file --batch`. Its twin, which must parse alike, is in skills/explorer/surface/src/repo.ts. */
const texts = async (dir: string, tree: string, paths: string[]): Promise<Record<string, string>> => {
  if (!paths.length) return {}

  const child = Bun.spawn(["git", "cat-file", "--batch"], { cwd: dir, stdin: "pipe", stdout: "pipe", stderr: "ignore" })

  child.stdin.write(paths.map((path) => `${tree}:${path}\n`).join(""))
  child.stdin.end()

  const out = Buffer.from(await new Response(child.stdout).arrayBuffer())
  const found: Record<string, string> = {}
  let at = 0

  // Each answer is a header line, `SHA blob SIZE` (or `NAME missing`), then that many bytes and a newline.
  for (const path of paths) {
    const end = out.indexOf(10, at)

    if (end < 0) break

    const size = Number(/ blob (\d+)$/.exec(out.subarray(at, end).toString())?.[1] ?? -1)

    if (size < 0) {
      at = end + 1
      continue
    }
    found[path] = out.subarray(end + 1, end + 1 + size).toString("utf8")
    at = end + 1 + size + 1
  }

  return found
}

/** Reviews kept in a directory, one `N.json` a review; written by writing a file of its own and renaming it over. */
const records = (kept: string) => ({
  load: (): Review[] => {
    let names: string[] = []

    try {
      names = readdirSync(kept).filter((name) => /^\d+\.json$/.test(name))
    } catch {
      return []
    }

    return names
      .flatMap((name) => {
        try {
          return reviewOf(JSON.parse(readFileSync(join(kept, name), "utf8"))) ?? []
        } catch {
          return []
        }
      })
      .sort((a, b) => a.n - b.n)
  },
  save: (review: Review) => {
    const file = join(kept, `${review.n}.json`)
    // A name of this write alone: two writers of one file never share a temporary file, so neither tears the other's.
    const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`

    mkdirSync(kept, { recursive: true })
    writeFileSync(temporary, `${JSON.stringify(review, null, 2)}\n`)
    renameSync(temporary, file)
  },
  hear: (changed: () => void, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined

      mkdirSync(kept, { recursive: true })

      const watcher = watch(kept, (_, name) => {
        if (name?.endsWith(".tmp")) return
        clearTimeout(timer)
        timer = setTimeout(changed, BURST_MS)
      })

      signal.addEventListener("abort", () => {
        clearTimeout(timer)
        watcher.close()
        resolve()
      })
    }),
})

/** Reviews kept in this process alone, where no state directory is given: nothing outlives it. */
const held = () => {
  const reviews = new Map<number, Review>()

  return {
    load: () => [...reviews.values()].sort((a, b) => a.n - b.n),
    save: (review: Review) => void reviews.set(review.n, structuredClone(review)),
    hear: (_: () => void, signal: AbortSignal) => new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve())),
  }
}

/** The port over the repository at `dir`, keeping reviews under `kept`; the working tree is looked at every `every` ms. */
export function port(dir: string, kept: string | undefined, every = 1000): Port {
  const store = kept ? records(kept) : held()
  /**
   * The working tree hashed as a tree. Unless `keep`, it writes its new objects (an untracked file's blob, a fresh `.env` among
   * them) into a directory of their own, the repository's store read through as an alternate, removed after: looking every
   * second leaves nothing in `.git/objects`. Reading a review keeps them, since the reviewer's `git diff` needs the tree.
   */
  const hashed = async (keep: boolean) => {
    const top = await git(dir, ["rev-parse", "--show-toplevel"])

    if (!top.ok) return undefined

    // A copy of the real index, so git hashes only what changed since it was last staged, and the real one stays as it is.
    const [real, objects] = (await git(dir, ["rev-parse", "--git-path", "index", "--git-path", "objects"])).out.trim().split("\n").map((p) => (isAbsolute(p) ? p : join(dir, p)))
    const scratch = mkdtempSync(join(tmpdir(), "babavoss-review-"))
    const index = join(scratch, "index")
    const env: Record<string, string> = { GIT_INDEX_FILE: index, ...(!keep && { GIT_OBJECT_DIRECTORY: join(scratch, "objects"), GIT_ALTERNATE_OBJECT_DIRECTORIES: objects! }) }

    try {
      mkdirSync(join(scratch, "objects"))
      if (existsSync(real!)) copyFileSync(real!, index)
      if (!(await git(dir, ["add", "-A"], env)).ok) return undefined

      const written = await git(dir, ["write-tree"], env)

      return written.ok ? written.out.trim() : undefined
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  }
  const tree = () => hashed(true)

  return {
    dir,
    kept,
    ...store,
    tree,
    look: async (seen, signal) => {
      let last: string | undefined | null = null

      while (!signal.aborted) {
        const now = await hashed(false)

        if (now !== last && !signal.aborted) seen(now)
        last = now
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, every)

          signal.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true })
        })
      }
    },
    // Its twin, which must resolve a base alike or the explorer's map and this review diff from different trees, is `based`
    // in skills/explorer/surface/src/repo.ts: a change to one is a change to both.
    based: async (base) => {
      const said = base.trim()

      if (!said || said.startsWith("-")) return undefined

      const isBranch = (await Promise.all(["refs/heads/", "refs/remotes/"].map((prefix) => git(dir, ["rev-parse", "--verify", "--quiet", `${prefix}${said}`])))).some((r) => r.ok)
      const from = isBranch ? (await git(dir, ["merge-base", "HEAD", said])).out.trim() : said
      const tree = from ? (await git(dir, ["rev-parse", "--verify", "--quiet", `${from}^{tree}`])).out.trim() : ""
      const commit = from ? (await git(dir, ["rev-parse", "--verify", "--quiet", `${from}^{commit}`])).out.trim() : ""

      if (!tree) return undefined

      return { tree, said: isBranch ? `where HEAD left ${said}, ${from.slice(0, 7)}` : commit ? `commit ${commit.slice(0, 7)}` : `tree ${tree.slice(0, 7)}` }
    },
    touched: async (base, head) => {
      const [numstat, status] = await Promise.all([
        git(dir, ["diff", "-z", "-M", "--numstat", base, head]),
        git(dir, ["diff", "-z", "-M", "--name-status", base, head]),
      ])
      const files = parseTouched(numstat.out, status.out)
      const live = files.filter((f) => f.status !== "deleted" && !f.binary).map((f) => f.path)
      const read = await texts(dir, head, live)

      return files.map((f) => ({ ...f, lines: read[f.path] === undefined ? 0 : lineCount(read[f.path]!) }))
    },
    quote: async (tree, file, line) => {
      const text = (await texts(dir, tree, [file]))[file]

      if (text === undefined) return undefined

      const lines = (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n")
      const from = Math.max(1, line - SPAN)

      return { from, lines: lines.slice(from - 1, Math.min(lines.length, line + SPAN)) }
    },
  }
}
