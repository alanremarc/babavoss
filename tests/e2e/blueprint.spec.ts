// End-to-end check of blueprint state: notes shared by the babas of one home through a tracked file

import { afterEach, describe, expect, it } from "bun:test"
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { REPO_ROOT, runGoBaba, startGoDaemon, type GoDaemonHandle } from "../support/go-daemon.ts"

const tempDirs: string[] = []
const daemons: GoDaemonHandle[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

async function makeHome(): Promise<string> {
  const home = await makeTempDir("baba-e2e-home-")
  await cp(join(REPO_ROOT, "tests", "fixtures", "notes"), join(home, "skills", "notes"), { recursive: true })

  return home
}

async function pollUntil(predicate: () => Promise<boolean>, timeoutMs = 6_000): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (!(await predicate())) {
    if (Date.now() > deadline) {
      throw new Error(`pollUntil timed out after ${timeoutMs}ms`)
    }
    await new Promise((r) => setTimeout(r, 20))
  }
}

afterEach(async () => {
  while (daemons.length > 0) {
    await daemons.pop()!.stop()
  }
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe("blueprint state", () => {
  it("reaches every baba of the skill in its home, hears edits made outside, and is never written over when broken", async () => {
    const dataDir = await makeTempDir("baba-e2e-data-")
    const home = await makeHome()
    const otherHome = await makeHome()
    daemons.push(await startGoDaemon({ dataDir, home }))

    const open = async (cwd: string): Promise<string> => {
      const res = await runGoBaba(["open", "notes", "--headless", "--json", "--home", cwd], { dataDir, cwd })
      expect(res.stderr).toBe("")

      return (JSON.parse(res.stdout) as { babaId: string }).babaId
    }
    const run = async (...args: string[]): Promise<string> => {
      const res = await runGoBaba(args, { dataDir, cwd: home })

      return res.stdout + res.stderr
    }
    const a = await open(home)
    const b = await open(home)
    const elsewhere = await open(otherHome)

    expect(await run(b, "/")).toContain("Notes (0)")
    expect(await run(a, "add", "to=shared", "text=Map", "--gen", "0")).toContain("200 OK")
    await pollUntil(async () => (await run(b, "/", "--full")).includes("Map"))
    expect(await run(elsewhere, "/", "--full")).not.toContain("Map")

    const file = join(home, ".baba", "blueprints", "notes.json")
    const written = await readFile(file, "utf8")
    expect(written).toBe(`${JSON.stringify({ notes: ["Map"] }, null, 2)}\n`)

    await writeFile(file, written.replace('"Map"', '"Renamed by git"'))
    await pollUntil(async () => (await run(b, "/", "--full")).includes("Renamed by git"))

    await writeFile(file, `<<<<<<< ours\n${written}`)
    await pollUntil(async () => (await run(b, "/", "--full")).includes("Shared notes cannot be read"))
    expect(await run(a, "add", "to=shared", "text=Lost", "--gen", "1")).toContain("422")
    expect(await readFile(file, "utf8")).toStartWith("<<<<<<< ours")
  })
})
