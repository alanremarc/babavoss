// Checks that a skill builds under the names of its blueprint, the older `surface` ones included

import { afterEach, describe, expect, it } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { buildSplitSkill } from "../../scripts/build-skills.ts"

const dirs: string[] = []

async function makeSkill(name: "blueprint" | "surface"): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "baba-build-"))
  dirs.push(dir)
  await writeFile(
    join(dir, `${name}.json`),
    JSON.stringify({ schemaVersion: 1, name: "tiny", version: "0.1.0", description: "Tiny", entry: `./${name}.ts`, dist: "./dist" }),
  )
  await writeFile(join(dir, `${name}.ts`), "Object.assign(globalThis, { ran: true })\n")

  return dir
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe("buildSplitSkill", () => {
  for (const name of ["blueprint", "surface"] as const) {
    it(`builds ${name}.json into dist/${name}.js`, async () => {
      const dir = await makeSkill(name)

      expect((await buildSplitSkill(dir)).files).toEqual([`${name}.js`, "index.html"].sort())
      expect(await readFile(join(dir, "dist", "index.html"), "utf8")).toContain(`src="/${name}.js"`)
    })
  }

  it("says which file is missing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "baba-build-"))
    dirs.push(dir)

    await expect(buildSplitSkill(dir)).rejects.toThrow("No blueprint.json")
  })
})
