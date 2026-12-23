// Checks what a skill builds into: its program, its page, and the screen only when it has one

import { afterEach, describe, expect, it } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { buildSplitSkill } from "../../scripts/build-skills.ts"

const dirs: string[] = []

async function makeSkill(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "baba-build-"))
  dirs.push(dir)
  await writeFile(join(dir, "blueprint.ts"), "Object.assign(globalThis, { ran: true })\n")

  return dir
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe("buildSplitSkill", () => {
  it("gives a blueprint without a screen a page that runs nothing", async () => {
    const dir = await makeSkill()

    expect((await buildSplitSkill(dir)).files).toEqual(["blueprint.js", "index.html"])
    expect(await readFile(join(dir, "dist", "index.html"), "utf8")).not.toContain("<script")
  })

  it("loads only the screen in the page of a blueprint that has one", async () => {
    const dir = await makeSkill()
    await mkdir(join(dir, "ui"))
    await writeFile(join(dir, "ui", "index.tsx"), "Object.assign(globalThis, { shown: true })\n")

    expect((await buildSplitSkill(dir)).files).toContain("ui.js")
    const page = await readFile(join(dir, "dist", "index.html"), "utf8")
    expect([...page.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1])).toEqual(["/ui.js"])
  })

  it("puts everything the program needs into one file, and the avatar beside it", async () => {
    const dir = await makeSkill()
    await writeFile(join(dir, "words.ts"), 'export const word = "from another file"\n')
    await writeFile(join(dir, "blueprint.ts"), 'import { word } from "./words.ts"\nObject.assign(globalThis, { word })\n')
    await writeFile(join(dir, "avatar.svg"), "<svg/>")

    expect((await buildSplitSkill(dir)).files).toEqual(["avatar.svg", "blueprint.js", "index.html"])
    const program = await readFile(join(dir, "dist", "blueprint.js"), "utf8")
    expect(program).toContain("from another file")
    expect(program).not.toMatch(/^\s*import\b/m)
  })

  it("says which file is missing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "baba-build-"))
    dirs.push(dir)

    await expect(buildSplitSkill(dir)).rejects.toThrow("No blueprint.ts")
  })
})
