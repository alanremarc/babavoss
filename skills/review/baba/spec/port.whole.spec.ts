// The real port against a scratch git repository: the working tree as a tree that moves with an edit and leaves the index
// alone, bases resolved as git resolves them, the files a change touches, the lines around a finding, and records written
// whole and heard back.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
import { afterAll, expect, test } from "bun:test"
import { port } from "../src/port.ts"
import type { Review } from "../src/records.ts"

const root = mkdtempSync(join(tmpdir(), "review-port-"))
const repo = join(root, "repo")
const git = (...args: string[]) => spawnSync("git", args, { cwd: repo, encoding: "utf8" }).stdout.trim()

spawnSync("git", ["init", "-q", "-b", "main", repo])
git("config", "user.email", "spec@example.com")
git("config", "user.name", "spec")
writeFileSync(join(repo, "a.ts"), "one\ntwo\nthree\n")
writeFileSync(join(repo, "gone.ts"), "x\n")
writeFileSync(join(repo, "moved.ts"), "a\nb\nc\nd\ne\nf\n")
git("add", "-A")
git("commit", "-qm", "base")
git("checkout", "-qb", "work")

afterAll(() => rmSync(root, { recursive: true, force: true }))

test("the working tree is read as a tree, moves with an edit, and the index is left as it was", async () => {
  const io = port(repo, join(root, "kept"))
  const before = await io.tree()

  expect(before).toBe(git("rev-parse", "HEAD^{tree}"))
  writeFileSync(join(repo, "a.ts"), "one\nTWO\nthree\nfour\n")
  rmSync(join(repo, "gone.ts"))
  git("mv", "moved.ts", "renamed.ts")
  writeFileSync(join(repo, "new.ts"), "n\n")

  const head = (await io.tree())!

  expect(head).not.toBe(before)
  expect(git("status", "--porcelain")).toContain("?? new.ts")

  const base = await io.based("main")

  expect(base).toMatchObject({ tree: before, said: expect.stringContaining("where HEAD left main") })
  expect(await io.based("--output=/tmp/x")).toBeUndefined()
  expect(await io.based("nowhere")).toBeUndefined()
  expect(await io.touched(base!.tree, head)).toEqual([
    { path: "a.ts", status: "modified", plus: 2, minus: 1, lines: 4 },
    { path: "gone.ts", status: "deleted", plus: 0, minus: 1, lines: 0 },
    { path: "new.ts", status: "added", plus: 1, minus: 0, lines: 1 },
    { path: "renamed.ts", from: "moved.ts", status: "renamed", plus: 0, minus: 0, lines: 6 },
  ])
  expect(await io.quote(head, "a.ts", 2)).toEqual({ from: 1, lines: ["one", "TWO", "three", "four"] })
})

test("looking at the working tree writes nothing into .git/objects; reading a review keeps the tree a reviewer's git diff needs", async () => {
  const io = port(repo, join(root, "kept"), 10)
  const secret = `TOKEN=${Math.random().toString(36).slice(2)}\n`

  writeFileSync(join(repo, ".env"), secret)

  const blob = spawnSync("git", ["hash-object", "--stdin"], { cwd: repo, input: secret, encoding: "utf8" }).stdout.trim()
  const stored = () => spawnSync("git", ["cat-file", "-e", blob], { cwd: repo }).status === 0
  const ctrl = new AbortController()
  const seen: (string | undefined)[] = []
  const looking = io.look((tree) => void seen.push(tree), ctrl.signal)

  for (let i = 0; i < 200 && !seen.length; i++) await Bun.sleep(10)
  ctrl.abort()
  await looking
  expect(seen[0]).toMatch(/^[0-9a-f]{40}$/)
  expect(stored()).toBe(false)

  const head = await io.tree()

  expect(head).toBe(seen[0])
  expect(stored()).toBe(true)
  expect(git("diff", "--name-only", git("rev-parse", "main^{tree}"), head!)).toContain(".env")
  rmSync(join(repo, ".env"))
})

test("outside a repository there is no tree", async () => {
  expect(await port(root, undefined).tree()).toBeUndefined()
})

test("records are written whole and heard back", async () => {
  const io = port(repo, join(root, "records"))
  const ctrl = new AbortController()
  let heard = 0
  const hearing = io.hear(() => void (heard += 1), ctrl.signal)
  const review = { n: 3, v: 1, dir: repo, base: "main", baseTree: "b", said: "", head: "h", read: 0, files: [], perspectives: [], findings: [], t: 0 } as Review

  io.save(review)
  writeFileSync(join(root, "records", "9.json"), "{ torn")
  expect(io.load()).toEqual([review])
  for (let i = 0; i < 100 && !heard; i++) await Bun.sleep(20)
  expect(heard).toBeGreaterThan(0)
  ctrl.abort()
  await hearing
})
