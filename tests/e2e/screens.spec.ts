// End-to-end check of screens: several browser tabs show one running baba, and the baba runs on when they leave

import { afterEach, describe, expect, it } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fetchFromBaba, openScreen, pollUntil, startVoss, type RunningVoss } from "../support/voss.ts"

const tempDirs: string[] = []
const running: RunningVoss[] = []

afterEach(async () => {
  while (running.length > 0) {
    await running.pop()!.stop()
  }
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe("screens", () => {
  it("shows one baba, run by the voss, in two browser tabs", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "baba-e2e-data-"))
    const home = await mkdtemp(join(tmpdir(), "baba-e2e-home-"))
    tempDirs.push(dataDir, home)

    const skillDir = join(home, "skills", "counter")
    const distDir = join(skillDir, "dist")
    await mkdir(distDir, { recursive: true })
    await writeFile(
      join(skillDir, "blueprint.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "counter",
        version: "0.1.0",
        description: "Counter",
        entry: "./blueprint.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    const programJs = `let n = 0
window.__baba = {
  form: "test/1",
  view: (route) => ({ route, title: "Counter", facts: { n }, actions: [{ name: "inc", description: "Increment" }] }),
  act: (action) => {
    if (action !== "inc") return { ok: false, status: 422, reason: "unknown" }
    n += 1
    return { ok: true, summary: "n=" + n }
  },
  dump: () => ({ n }),
  boot: (found) => { if (found) n = found.body.n },
}\n`
    await writeFile(join(skillDir, "blueprint.ts"), programJs, "utf8")
    await writeFile(join(distDir, "blueprint.js"), programJs, "utf8")
    await writeFile(
      join(distDir, "index.html"),
      `<!doctype html><html><head><title>counter</title></head><body><div id="app"></div></body></html>\n`,
      "utf8",
    )

    const voss = await startVoss({ dataDir, home })
    running.push(voss)
    const openTab = () => openScreen(voss.info, "counter", "p-cnt1")

    // The page gets no program to run: the voss keeps it.
    expect(await (await fetchFromBaba(voss.info, "counter", "p-cnt1", "/blueprint.js")).text()).not.toContain("__baba")

    const tab1 = await openTab()
    const tab2 = await openTab()
    const pushedGens: number[] = []
    tab2.subscribe((change) => pushedGens.push(change.gen))
    expect((await tab2.view("/")).view.facts.n).toBe(0)

    // One tab acts, the voss runs it, and the other tab is shown the result.
    const actRes = await tab1.act("inc")
    expect(actRes.result.ok).toBe(true)
    expect(actRes.gen).toBe(1)
    expect(actRes.view?.facts.n).toBe(1)
    await pollUntil(() => pushedGens.includes(1))
    expect(tab2.gen).toBe(1)

    // An asked-for view answers the asker only.
    const heard = pushedGens.length
    const own = await tab2.view("/")
    expect(own.view.facts.n).toBe(1)
    expect(pushedGens.length).toBe(heard)

    // The baba runs on when a tab leaves.
    tab1.close()
    expect((await tab2.act("inc")).view?.facts.n).toBe(2)
    expect((await tab2.act("nope")).result).toMatchObject({ ok: false, status: 422 })

    tab2.close()
  })
})
