// Checks what a skill builds into: its firmware in one file, and a screen only when it has one

import { afterEach, describe, expect, it } from "bun:test"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { buildSplitSkill } from "../../scripts/build-skills.ts"

const dirs: string[] = []

async function makeSkill(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "baba-build-"))
  dirs.push(dir)
  await writeFile(join(dir, "firmware.ts"), "Object.assign(globalThis, { ran: true })\n")

  return dir
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe("buildSplitSkill", () => {
  it("builds firmware without a screen into one file, and leaves nothing else behind", async () => {
    const dir = await makeSkill()

    expect((await buildSplitSkill(dir)).files).toEqual(["firmware.js"])
    expect((await readdir(dir)).sort()).toEqual(["firmware.js", "firmware.ts"])
  })

  it("replaces the whole screen of the last build", async () => {
    const dir = await makeSkill()
    await mkdir(join(dir, "screen"))
    await writeFile(join(dir, "screen", "old.js"), "")
    await mkdir(join(dir, "ui"))
    await writeFile(join(dir, "ui", "index.tsx"), "Object.assign(globalThis, { shown: true })\n")

    await buildSplitSkill(dir)
    expect((await readdir(join(dir, "screen"))).sort()).toEqual(["index.html", "ui.js"])

    await rm(join(dir, "ui"), { recursive: true })
    await buildSplitSkill(dir)
    expect(await readdir(dir)).not.toContain("screen")
  })

  it("keeps the last build when the next one fails", async () => {
    const dir = await makeSkill()
    await buildSplitSkill(dir)
    const last = await readFile(join(dir, "firmware.js"), "utf8")
    await writeFile(join(dir, "firmware.ts"), 'import "./gone.ts"\n')

    await expect(buildSplitSkill(dir)).rejects.toThrow()
    expect(await readFile(join(dir, "firmware.js"), "utf8")).toBe(last)
    expect((await readdir(dir)).sort()).toEqual(["firmware.js", "firmware.ts"])
  })

  it("loads only the screen in the page of firmware that has one", async () => {
    const dir = await makeSkill()
    await mkdir(join(dir, "ui"))
    await writeFile(join(dir, "ui", "index.tsx"), "Object.assign(globalThis, { shown: true })\n")

    expect((await buildSplitSkill(dir)).files).toContain("screen/ui.js")
    const page = await readFile(join(dir, "screen", "index.html"), "utf8")
    expect([...page.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1])).toEqual(["/ui.js"])
  })

  it("puts everything the program needs into one file", async () => {
    const dir = await makeSkill()
    await writeFile(join(dir, "words.ts"), 'export const word = "from another file"\n')
    await writeFile(join(dir, "firmware.ts"), 'import { word } from "./words.ts"\nObject.assign(globalThis, { word })\n')

    await buildSplitSkill(dir)
    const program = await readFile(join(dir, "firmware.js"), "utf8")
    expect(program).toContain("from another file")
    expect(program).not.toMatch(/^\s*import\b/m)
  })

  it("says which file is missing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "baba-build-"))
    dirs.push(dir)

    await expect(buildSplitSkill(dir)).rejects.toThrow("No firmware.ts")
  })
})
