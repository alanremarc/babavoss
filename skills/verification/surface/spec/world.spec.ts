// The repository port over a real scratch git repository: case files read from both places, the working tree read as a
// git tree that moves with an edit and not with an ignored file, and a watch that hears a case file added.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, test } from "bun:test"
import { repo } from "../src/world.ts"

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const scratch = () => {
  const root = mkdtempSync(join(tmpdir(), "verification-repo-"))
  const git = (...args: string[]) => spawnSync("git", ["-c", "user.name=spec", "-c", "user.email=spec@example.com", ...args], { cwd: root, encoding: "utf8" })

  dirs.push(root)
  mkdirSync(join(root, "verification", "cli"), { recursive: true })
  mkdirSync(join(root, ".local", "verification"), { recursive: true })
  writeFileSync(join(root, ".gitignore"), ".local/\n")
  writeFileSync(join(root, "verification", "cli", "start.md"), "---\nid: start\n---\n# Start\n\n## Steps\n1. Run it. **Expect:** exit 0.\n")
  writeFileSync(join(root, "verification", "README.md"), "# The suite\n")
  writeFileSync(join(root, ".local", "verification", "mine.md"), "---\nid: mine\n---\n# Mine\n\n## Steps\n1. Try. **Expect:** works.\n")
  git("init", "-q")
  git("add", "-A")
  git("commit", "-qm", "start")

  return { root, git }
}
const poll = async (ok: () => boolean) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
  expect(ok()).toBe(true)
}

test("reads cases from verification/ and .local/verification/, a README left out", () => {
  const { root } = scratch()

  expect(repo(root).read()).toMatchObject({
    cases: [
      { id: "start", where: "shared", path: "verification/cli/start.md" },
      { id: "mine", where: "local", path: ".local/verification/mine.md" },
    ],
    broken: [],
  })
})

test("reads the working tree as a git tree that an edit moves, an ignored file does not, and the index is left as it was", () => {
  const { root, git } = scratch()
  const r = repo(root)
  const before = r.tree()

  expect(before).toBe(git("rev-parse", "HEAD^{tree}").stdout.trim())
  writeFileSync(join(root, ".local", "scratch.txt"), "ignored")
  expect(r.tree()).toBe(before)
  writeFileSync(join(root, "app.ts"), "export {}\n")
  expect(r.tree()).not.toBe(before)
  expect(git("status", "--porcelain").stdout).toBe("?? app.ts\n")
  expect(repo(tmpdir()).tree()).toBe("")
})

test("hears a case file added while it watches", async () => {
  const { root } = scratch()
  const controller = new AbortController()
  let heard = 0
  const watching = repo(root).watch(() => heard++, controller.signal)

  writeFileSync(join(root, "verification", "cli", "stop.md"), "---\nid: stop\n---\n# Stop\n")
  await poll(() => heard > 0)
  controller.abort()
  await watching
  expect(repo(root).read().broken).toEqual([{ path: "verification/cli/stop.md", why: "no `## Steps` heading" }])
})
