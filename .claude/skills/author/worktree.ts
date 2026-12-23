// What the author's program reads and writes in its home: the design file, and where the branch stands against a base

import { hostRefusal } from "babavoss/core"
import type { Host } from "babavoss/contracts"

export const DESIGN_PATH = "docs/DESIGN.md"

/** Git is asked again once what it said is this old. The design file is read again whenever its folder changed. */
const GIT_FRESH_MS = 10_000

export interface Standpoint {
  /** The design as it is in the home, or null when the file is missing. */
  readonly text: string | null
  readonly branch: string
  /** The commit the round is compared with: where the branch left the base. */
  readonly baseAt: string | null
  /** The design at that commit, or null when it had none. */
  readonly baseText: string | null
  /** Why the design or its base could not be read. */
  readonly problem: string | null
}

export interface Worktree {
  look(base: string): Promise<Standpoint>
  /** The design alone, or null when the file is missing. Throws when the person turned the read off. */
  read(): Promise<string | null>
  /** Says whether a ref names a commit here, or why git could not say. */
  knows(ref: string): Promise<boolean | string>
  write(text: string): Promise<void>
}

function reasonOf(err: unknown): string {
  return hostRefusal(err) ?? (err instanceof Error ? err.message : String(err))
}

export function createWorktree(host: () => Host): Worktree {
  let file: { text: string | null } | null = null
  let watching = false
  let git: { base: string; at: number; branch: string; baseAt: string | null; baseText: string | null; problem: string | null } | null = null

  async function run(label: string, args: readonly string[]): Promise<{ ok: boolean; out: string; err: string }> {
    const result = await host().exec({ command: "git", args, label, kind: "read" })

    return { ok: result.exitCode === 0, out: result.stdout, err: result.stderr.trim() }
  }

  async function design(): Promise<string | null> {
    if (!watching) {
      try {
        await host().fs.watch({ path: "docs", label: "Watch the design", kind: "read" }, () => {
          file = null
        })
        watching = true
      } catch {
        // Without a watch, the file is read for every view.
      }
    }
    if (file && watching) {
      return file.text
    }
    let text: string | null

    try {
      text = (await host().fs.read({ path: DESIGN_PATH, label: "Read the design", kind: "read" })).content ?? null
    } catch (err) {
      if (hostRefusal(err)) {
        throw err
      }
      text = null
    }
    file = { text }

    return text
  }

  async function against(base: string): Promise<NonNullable<typeof git>> {
    if (git && git.base === base && Date.now() - git.at < GIT_FRESH_MS) {
      return git
    }
    const head = await run("Read the branch", ["rev-parse", "--abbrev-ref", "HEAD"])
    const branch = head.ok ? head.out.trim() : ""
    const fork = head.ok ? await run("Read the base", ["merge-base", "HEAD", base]) : head
    let baseAt: string | null = null
    let baseText: string | null = null
    let problem: string | null = null

    if (!head.ok) {
      problem = head.err || "this home is not a git checkout"
    } else if (!fork.ok) {
      problem = `${base} is no branch, tag or commit here`
    } else {
      baseAt = fork.out.trim()
      // The file at one commit never changes, so it is read once.
      if (git && git.baseAt === baseAt) {
        baseText = git.baseText
      } else {
        const shown = await run("Read the design's base", ["show", `${baseAt}:${DESIGN_PATH}`])

        baseText = shown.ok ? shown.out : null
      }
    }
    git = { base, at: Date.now(), branch, baseAt, baseText, problem }

    return git
  }

  return {
    async look(base: string): Promise<Standpoint> {
      try {
        const text = await design()
        const stand = await against(base)

        return { text, branch: stand.branch, baseAt: stand.baseAt, baseText: stand.baseText, problem: stand.problem }
      } catch (err) {
        return { text: null, branch: "", baseAt: null, baseText: null, problem: reasonOf(err) }
      }
    },

    read: design,

    async knows(ref: string): Promise<boolean | string> {
      try {
        return (await run("Check a ref", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])).ok
      } catch (err) {
        return reasonOf(err)
      }
    },

    async write(text: string): Promise<void> {
      await host().fs.write({ path: DESIGN_PATH, content: text, label: "Write the design", kind: "change" })
      file = { text }
    },
  }
}
