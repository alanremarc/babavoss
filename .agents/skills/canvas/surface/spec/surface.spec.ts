// Stories for the Canvas file list and its visual render, with filesystem checks for both sources.
import { expect, test } from "bun:test"
import { story } from "babavoss/core/index.ts"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { scan } from "../src/files.ts"
import canvas from "../src/surface.ts"

test("the person and agent see both copies of a canvas and can render the one they choose", async () => {
  const { agent, person, world } = story(canvas)
  const tracked = { source: "tracked" as const, name: "flow", html: "<h1>Shared flow</h1>" }
  const local = { source: "local" as const, name: "flow", html: '<section id="retry-path"><h2>Local draft</h2></section>' }
  const path = "/files/local/flow"
  const section = `${path}/sections/retry-path`

  await world.send((command) => command.kind === "watch", { kind: "files", canvases: [tracked, local] })
  expect(agent.sees()).toMatchObject({ canvases: [
    { at: "/files/tracked/flow", file: "canvases/flow.html" },
    { at: path, file: ".local/canvases/flow.html" },
  ] })
  expect(JSON.stringify(agent.sees())).not.toContain(local.html)
  expect(person.sees(path)).toMatchObject({ html: local.html, sections: [{ at: section, id: "retry-path" }] })
  expect(agent.sees(section)).toMatchObject({ title: "retry path", canvas: { at: path } })
  expect(await person.call("/viewport", "viewport", {
    width: 1064, height: 800, mode: "dark", scale: 110, reduced: true, theme: "absolutely", hue: 42, tint: 12, vivid: 52,
  })).toMatchObject({ outcome: "written" })
  expect(await agent.call(path, "render", { source: "tracked", name: "flow", mode: "tab", width: 0 })).toMatchObject({ outcome: "refused" })
  expect(await agent.call(path, "render", { source: "local", name: "flow", mode: "tab", width: 0 })).toMatchObject({ outcome: "written" })
  expect(world.commands()).toContainEqual({ kind: "render", canvas: local, viewport: {
    width: 1064, height: 800, mode: "dark", scale: 110, reduced: true, theme: "absolutely",
  } })
  expect(person.sees(path)).toMatchObject({ rendering: true })
  expect(await agent.call(path, "render", { source: "local", name: "flow", mode: "light", width: 390 })).toMatchObject({ outcome: "refused" })

  const result = { image: "/tmp/flow.png", html: "/tmp/flow.html", width: 1064, height: 100, contentHeight: 100, diagnostics: [] }

  await world.settle((command) => command.kind === "render", { kind: "rendered", result })
  expect(agent.sees(path)).toMatchObject({ preview: result })
  await agent.call(path, "render", { source: "local", name: "flow", mode: "light", width: 390 })
  expect(world.commands().find((command) => command.kind === "render")).toMatchObject({ viewport: { mode: "light", width: 390, scale: 110 } })
  await world.settle((command) => command.kind === "render", { kind: "failed", error: "Chrome unavailable" })
  expect(person.sees(path)).toMatchObject({ renderError: "Chrome unavailable" })
  await world.send((command) => command.kind === "watch", { kind: "files", canvases: [{ ...local, html: "<h1>Revised</h1>" }] })
  expect(agent.sees(path)).not.toHaveProperty("renderError")
  expect(person.sees(path)).toMatchObject({ html: "<h1>Revised</h1>", sections: [] })
})

test("discovers HTML in tracked and local directories without reading symlinks or oversized files", () => {
  const dir = mkdtempSync(join(tmpdir(), "canvas-files-"))

  try {
    expect(scan(dir)).toEqual([])
    mkdirSync(join(dir, "canvases"))
    mkdirSync(join(dir, ".local/canvases"), { recursive: true })
    writeFileSync(join(dir, "canvases/flow.html"), "<h1>Flow</h1>")
    writeFileSync(join(dir, ".local/canvases/flow.html"), "<h1>Draft</h1>")
    writeFileSync(join(dir, "canvases/file.md"), "# Ignored")
    writeFileSync(join(dir, "canvases/large.html"), Buffer.alloc(1024 * 1024 + 1))
    symlinkSync(join(dir, "canvases/flow.html"), join(dir, ".local/canvases/link.html"))
    expect(scan(dir)).toEqual([
      { source: "tracked", name: "flow", html: "<h1>Flow</h1>" },
      { source: "local", name: "flow", html: "<h1>Draft</h1>" },
    ])
    rmSync(join(dir, ".local/canvases"), { recursive: true })
    symlinkSync(join(dir, "canvases"), join(dir, ".local/canvases"))
    expect(scan(dir).map((canvas) => canvas.source)).toEqual(["tracked"])
  } finally {
    rmSync(dir, { recursive: true })
  }
})
