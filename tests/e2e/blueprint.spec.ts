// End-to-end check of blueprint state: imagine's tracked boards, shared by the babas of one home through a tracked file

import { afterEach, describe, expect, it } from "bun:test"
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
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
  await cp(join(REPO_ROOT, "skills", "imagine"), join(home, "skills", "imagine"), { recursive: true })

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
      const res = await runGoBaba(["open", "imagine", "--headless", "--json", "--home", cwd], { dataDir, cwd })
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

    expect(await run(b, "/")).toContain("Imagine (0 boards)")
    expect(await run(a, "create_board", "source=tracked", "name=map", "title=Map", "--gen", "0")).toContain("200 OK")
    await pollUntil(async () => (await run(b, "/", "--full")).includes("tracked/map"))
    expect(await run(elsewhere, "/", "--full")).not.toContain("tracked/map")

    const file = join(home, ".baba", "blueprints", "imagine.json")
    const written = await readFile(file, "utf8")
    expect(written).toBe(`${JSON.stringify({ boards: { map: { edges: [], subtitle: "", title: "Map", widgets: [] } } }, null, 2)}\n`)

    await writeFile(file, written.replace('"title": "Map"', '"title": "Renamed by git"'))
    await pollUntil(async () => (await run(b, "/", "--full")).includes("Renamed by git"))

    await writeFile(file, `<<<<<<< ours\n${written}`)
    await pollUntil(async () => (await run(b, "/", "--full")).includes("Tracked boards cannot be read"))
    expect(await run(a, "create_board", "source=tracked", "name=lost", "title=Lost", "--gen", "1")).toContain("422")
    expect(await readFile(file, "utf8")).toStartWith("<<<<<<< ours")
  })

  it("takes over the board files of an older imagine and leaves the files where they are", async () => {
    const dataDir = await makeTempDir("baba-e2e-data-")
    const home = await makeHome()
    const board = `${JSON.stringify({ title: "Old map", widgets: [], edges: [] })}\n`
    await mkdir(join(home, "canvases"))
    await writeFile(join(home, "canvases", "old.canvas.json"), board)
    daemons.push(await startGoDaemon({ dataDir, home }))

    const { stdout } = await runGoBaba(["open", "imagine", "--headless", "--json", "--home", home], { dataDir, cwd: home })
    const { babaId } = JSON.parse(stdout) as { babaId: string }
    const imported = await runGoBaba([babaId, "import_boards", "--gen", "0"], { dataDir, cwd: home })

    expect(imported.stdout).toContain("added 1 boards (tracked/old)")
    expect(await readFile(join(home, ".baba", "blueprints", "imagine.json"), "utf8")).toContain("Old map")
    expect(await readFile(join(home, "canvases", "old.canvas.json"), "utf8")).toBe(board)
  })
})
