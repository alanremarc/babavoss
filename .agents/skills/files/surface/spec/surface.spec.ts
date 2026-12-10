// Behavioral stories for Files: strictly read-only project exploration, lazy folder loading, preview vs pinned tabs,
// filename search, addressable `/open/:file` routes, and compact agent views via `detail()`.
import { describe, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { story } from "babavoss/core/index.ts"
import { encodeRoutePath } from "../src/disk.ts"
import { createFilesSurface, type FilesFileRouteView, type FilesRootView } from "../src/surface.ts"

const makeProject = () => {
  const dir = mkdtempSync(join(tmpdir(), "files-story-"))

  mkdirSync(join(dir, "src", "core"), { recursive: true })
  mkdirSync(join(dir, "node_modules", "pkg"), { recursive: true })
  writeFileSync(join(dir, "README.md"), "---\ntitle: Files Demo\n---\n\n# Hello\n\nRead-only explorer.\n")
  writeFileSync(join(dir, ".env"), "MODE=readonly\n")
  writeFileSync(join(dir, "src", "index.ts"), "export const answer = 42\n")
  writeFileSync(join(dir, "src", "core", "engine.ts"), "export function run() {\n  return true\n}\n")
  writeFileSync(join(dir, "node_modules", "pkg", "index.js"), "module.exports = 1\n")

  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

describe("files read-only explorer", () => {
  describe("lazy folder tree", () => {
    test("loads only the project root at start, expands folders on demand, and toggles hidden dotfiles", async () => {
      const fixture = makeProject()

      try {
        const s = story(createFilesSurface({ project: fixture.dir }))
        const start = s.person.sees("/") as unknown as FilesRootView

        expect(start.readOnly).toBe(true)
        expect(start.expanded).toEqual([fixture.dir])
        expect(start.dirs[fixture.dir]?.entries.map((e) => e.name)).toEqual(["node_modules", "src", "README.md"])
        expect(s.agent.offered("/")).toEqual(
          expect.arrayContaining(["open", "pin", "closeTab", "toggleDir", "expandDir", "collapseAll", "toggleHidden", "search", "refresh"]),
        )

        await s.person.call("/", "toggleHidden", {})
        const withHidden = s.person.sees("/") as unknown as FilesRootView

        expect(withHidden.showHidden).toBe(true)
        expect(withHidden.dirs[fixture.dir]?.entries.some((e) => e.name === ".env")).toBe(true)

        await s.person.call("/", "toggleDir", { path: "src" })
        const expanded = s.person.sees("/") as unknown as FilesRootView

        expect(expanded.dirs[join(fixture.dir, "src")]?.entries.map((e) => e.name)).toEqual(["core", "index.ts"])

        await s.person.call("/", "collapseAll", {})
        const collapsed = s.person.sees("/") as unknown as FilesRootView

        expect(collapsed.expanded).toEqual([fixture.dir])
      } finally {
        fixture.cleanup()
      }
    })
  })

  describe("preview and pinned file tabs", () => {
    test("single-click preview replaces in place, pinning keeps tabs open, and closing focuses a neighbor", async () => {
      const fixture = makeProject()

      try {
        const s = story(createFilesSurface({ project: fixture.dir }))

        await s.person.call("/", "open", { path: "README.md" })
        let view = s.person.sees("/") as unknown as FilesRootView

        expect(view.tabs.map((t) => [t.name, t.pinned, t.active])).toEqual([["README.md", false, true]])
        expect(view.openFile?.kind).toBe("text")
        if (view.openFile?.kind === "text") {
          expect(view.openFile.previewable).toBe("markdown")
        }

        // Opening another file without pinning replaces the unpinned preview tab.
        await s.person.call("/", "open", { path: "src/index.ts" })
        view = s.person.sees("/") as unknown as FilesRootView
        expect(view.tabs.map((t) => [t.name, t.pinned, t.active])).toEqual([["index.ts", false, true]])
        expect(view.expanded).toContain(join(fixture.dir, "src"))

        // Pinning keeps index.ts while opening engine.ts beside it.
        await s.person.call("/", "pin", { path: "src/index.ts" })
        await s.person.call("/", "pin", { path: "src/core/engine.ts" })
        view = s.person.sees("/") as unknown as FilesRootView
        expect(view.tabs.map((t) => [t.name, t.pinned, t.active])).toEqual([
          ["index.ts", true, false],
          ["engine.ts", true, true],
        ])

        // Closing the active rightmost tab focuses its left neighbor.
        await s.person.call("/", "closeTab", { path: "src/core/engine.ts" })
        view = s.person.sees("/") as unknown as FilesRootView
        expect(view.activePath).toBe(join(fixture.dir, "src", "index.ts"))
      } finally {
        fixture.cleanup()
      }
    })
  })

  describe("addressable file routes and refusals", () => {
    test("serves any readable file directly at /open/:file and refuses missing paths", async () => {
      const fixture = makeProject()

      try {
        const s = story(createFilesSurface({ project: fixture.dir }))
        const target = join(fixture.dir, "src", "core", "engine.ts")
        const route = `/open/${encodeRoutePath(target)}`
        const detailView = s.person.sees(route) as unknown as FilesFileRouteView

        expect(detailView.readOnly).toBe(true)
        expect(detailView.relPath).toBe(join("src", "core", "engine.ts"))
        expect(detailView.file.kind).toBe("text")

        const refused = await s.agent.call("/", "open", { path: "does-not-exist.ts" })

        expect(refused.outcome).toBe("refused")
      } finally {
        fixture.cleanup()
      }
    })
  })

  describe("project filename search", () => {
    test("finds nested source files while skipping node_modules unless explicitly queried", async () => {
      const fixture = makeProject()

      try {
        const s = story(createFilesSurface({ project: fixture.dir }))

        await s.agent.call("/", "search", { query: "index" })
        const view = s.person.sees("/") as unknown as FilesRootView

        expect(view.searchResult.hits.map((h) => h.relPath)).toEqual([join("src", "index.ts")])

        await s.agent.call("/", "search", { query: "node_modules" })
        const explicit = s.person.sees("/") as unknown as FilesRootView

        expect(explicit.searchResult.hits.some((h) => h.relPath.includes("node_modules"))).toBe(true)
      } finally {
        fixture.cleanup()
      }
    })
  })
})
