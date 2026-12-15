// What the explorer's stories share: a scratch project on disk, and a stand-in for git that reads that project's files
// as the working tree, hands the patch a story sets, and is stirred by hand as the working tree is heard to change.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { story } from "babavoss/core"
import { memory, type Memory, type Store } from "../src/journal.ts"
import type { Git } from "../src/repo.ts"
import { createExplorer } from "../src/surface.ts"

export const FILES: Record<string, string> = {
  "package.json": JSON.stringify({ name: "pkg", bin: { cli: "./bin/cli.ts" } }),
  "bin/cli.ts": 'import { run } from "../src/core/run.ts"\nrun()\n',
  "src/core/run.ts": 'import { clock } from "./clock.ts"\n\nexport const run = () => clock()\n',
  "src/core/clock.ts": ["// The clock.", "", "export const start = 1", "", "export function clock() {", "  return start", "}", ""].join("\n"),
  "src/ui/page.ts": "export const page = 1\n",
  "docs/notes.md": "# Notes\n\nNothing yet.\n",
}

/** A project on disk: its files written, a way to change them, and to take it away. */
export const scratch = (files = FILES) => {
  const dir = mkdtempSync(join(tmpdir(), "explorer-story-"))
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }

  for (const [path, text] of Object.entries(files)) write(path, text)

  return { dir, write, read: (path: string) => readFileSync(join(dir, path), "utf8"), remove: (path: string) => rmSync(join(dir, path), { force: true }), cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

/** Every file under a directory, with its text: what a story compares to say nothing was written there. */
export const snapshot = (dir: string): Record<string, string> => {
  const out: Record<string, string> = {}
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const full = join(at, name)

      if (statSync(full).isDirectory()) walk(full)
      else out[relative(dir, full)] = readFileSync(full, "utf8")
    }
  }

  walk(dir)

  return out
}

/** A patch that modifies these files, a line each, as git would print it. */
export const patchOf = (paths: string[]) =>
  paths.map((path) => [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, "@@ -1 +1 @@", "-was", "+now", ""].join("\n")).join("")

/** Git as a story holds it: the working tree is the scratch project, the change is the patch it sets, a stir is by hand. */
export const standIn = (dir: string) => {
  let patch = ""
  const listeners = new Set<() => void>()
  const git: Git = {
    trunk: () => "main",
    based: (base) => (base === "nowhere" ? undefined : { tree: `${base}-tree`, said: base === "main" ? "where HEAD left main, abc1234" : `commit ${base}`, commit: "tip" }),
    commits: () => [],
    files: () => Object.keys(snapshot(dir)).map((path) => ({ path, size: statSync(join(dir, path)).size })),
    texts: (_, paths) => Object.fromEntries(paths.map((path) => [path, readFileSync(join(dir, path), "utf8")])),
    diff: () => patch,
    watch: (changed, signal) =>
      new Promise<void>((done) => {
        listeners.add(changed)
        signal.addEventListener("abort", () => {
          listeners.delete(changed)
          done()
        })
      }),
  }

  return {
    git,
    /** The change from the trunk to the working tree, from now on. */
    change: (paths: string[]) => {
      patch = patchOf(paths)
    },
    /** The working tree is heard to change. */
    stir: () => {
      for (const listener of listeners) listener()
    },
  }
}

/** An explorer over a scratch project, its memory in a store the story holds, read once at the start. */
export const opened = async <S extends Store = ReturnType<typeof memory>>(options: { files?: Record<string, string>; start?: Partial<Memory>; store?: S; project?: ReturnType<typeof scratch> } = {}) => {
  const project = options.project ?? scratch(options.files)
  const repo = standIn(project.dir)
  const store = (options.store ?? memory(options.start)) as S
  const told = story(createExplorer({ project: project.dir, store, git: repo.git }), { effects: "real" })

  await told.world.idle()

  return { ...told, project, repo, store }
}
