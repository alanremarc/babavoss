// The port over a real repository: a map read from the trunk to the working tree tells its commits, what is not
// committed and a file not yet tracked; a commit the trunk already holds by its patch is no commit of the range; and
// reading writes nothing into the repository, not even into `.git` (no object, no index, no lock).
import { afterAll, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { blasted, readMap, steps } from "../src/maps.ts"
import { repo, WORKTREE } from "../src/repo.ts"

const root = mkdtempSync(join(tmpdir(), "explorer-repo-"))
const git = (...args: string[]) =>
  spawnSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@a", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@a" } }).stdout.trim()
const commit = (file: string, text: string, summary: string) => {
  writeFileSync(join(root, file), text)
  git("add", file)
  git("commit", "-q", "-m", summary)
}
/** Every path under `.git` with its size and time: what reading must leave as it was. */
const dotGit = () => {
  const out: string[] = []
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const full = join(at, name)
      const it = statSync(full)

      if (it.isDirectory()) walk(full)
      else out.push(`${relative(root, full)} ${it.size} ${it.mtimeMs}`)
    }
  }

  walk(join(root, ".git"))

  return out.sort()
}

afterAll(() => rmSync(root, { recursive: true, force: true }))

test("a map from the trunk tells the branch's commits, what is not committed, and a file not yet tracked, and writes nothing into .git", () => {
  git("init", "-q", "-b", "main")
  // Git's own background upkeep would write into .git between the two snapshots the stories compare.
  git("config", "maintenance.auto", "false")
  git("config", "gc.auto", "0")
  commit("package.json", JSON.stringify({ name: "pkg", bin: { cli: "./cli.ts" } }), "chore: a package")
  commit("cli.ts", 'import "./clock.ts"\n', "feat: a cli")
  commit("clock.ts", "export const now = 0\n", "feat: a clock")
  git("checkout", "-q", "-b", "work")
  commit("clock.ts", "export const now = 1\n", "fix: the clock starts at one")
  writeFileSync(join(root, "clock.ts"), "export const now = 2\n")
  writeFileSync(join(root, "notes.ts"), 'import "./clock.ts"\nexport const notes = 1\n')

  const before = dotGit()
  const io = repo(root)
  const read = readMap(io, "branch", "")

  if (typeof read === "string") throw new Error(read)

  const it = blasted(read, 1)

  expect(it.changes.map((change) => [change.path, change.status, change.plus, change.minus])).toEqual([
    ["clock.ts", "modified", 1, 1],
    ["notes.ts", "added", 2, 0],
  ])
  expect(steps(it).map((step) => [step.kind, step.summary])).toEqual([
    ["all", "The whole change"],
    ["wip", "Not committed"],
    ["commit", "fix: the clock starts at one"],
  ])
  expect(it.radius["clock.ts"]!.sort()).toEqual(["cli.ts", "notes.ts"])
  expect(io.texts(WORKTREE, ["clock.ts"])).toEqual({ "clock.ts": "export const now = 2\n" })
  expect(io.diff(it.tree, WORKTREE, ["notes.ts"])).toContain("+export const notes = 1")
  expect(dotGit()).toEqual(before)
})

test("a commit the trunk already holds by its patch, as a cherry-pick lands it, is no commit of the range", () => {
  git("checkout", "-q", "-f", "main")
  git("clean", "-qfd")
  git("checkout", "-q", "-b", "picked")
  commit("a.ts", "export const a = 1\n", "feat: a")
  commit("b.ts", "export const b = 1\n", "feat: b")
  git("checkout", "-q", "main")
  git("cherry-pick", git("rev-parse", "picked~1"))
  git("checkout", "-q", "picked")

  expect(repo(root).commits("main", git("rev-parse", "HEAD")).map((one) => one.summary)).toEqual(["feat: b"])
})
