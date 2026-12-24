// End-to-end check that a firmware's `text` reaches an agent: the `baba` binary prints it in place of the facts, and later only the parts that changed

import { afterEach, describe, expect, it } from "bun:test"
import { cp, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openScreen, REPO_ROOT, runBaba, startVoss, type RunningVoss } from "../support/voss.ts"

const CANVAS = join(REPO_ROOT, "skills", "canvas")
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

describe("a view told in text", () => {
  it("is what an agent reads: whole at first, then the changed parts, and in a 409", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "baba-text-data-"))
    const folder = await mkdtemp(join(tmpdir(), "baba-text-folder-"))

    tempDirs.push(dataDir, folder)
    await cp(CANVAS, join(folder, "skills", "canvas"), { recursive: true })
    const voss = await startVoss({ dataDir, folder })

    running.push(voss)

    const baba = (...args: string[]) => runBaba(args, { dataDir, cwd: folder })

    expect((await baba("tools")).stdout).toContain("  canvas — Make one to draft and explore an idea in space")

    const opened = await baba("open", "canvas", "--json")
    const id = (JSON.parse(opened.stdout) as { babaId: string }).babaId

    const first = await baba(id)

    expect(first.stdout).toContain(`canvas (${id}) / (gen 0) — A canvas without a question`)
    expect(first.stdout).toContain("- A card holds one idea. Give it a title that can stand alone.")
    expect(first.stdout).toContain("  - add(title:string, near?:string")
    expect(first.stdout).not.toContain("facts:")

    expect((await baba(id, "add", "title=One view", "text=Said once.", "--gen", "0")).exitCode).toBe(0)

    // The answer to an action already tells what it changed, and nothing the agent has read before.
    const second = await baba(id, "add", "title=Two tellings", "near=c1", "--gen", "1")

    expect(second.stdout).toContain(`200 OK canvas (${id}) (gen 2) — added c2 right of c1`)
    expect(second.stdout).toContain(`canvas (${id}) / (diff gen 1 -> 2)`)
    expect(second.stdout).toContain("A group of 2, row by row: c1 c2")
    expect(second.stdout).toContain("c2 Two tellings")
    expect(second.stdout).toContain("no longer said: alone")
    expect(second.stdout).not.toContain("c1 One view")
    expect(second.stdout).not.toContain("A card holds one idea")

    expect((await baba(id)).stdout).toContain("unchanged")

    // A person changes a card on the screen, so the agent's gen is old: the refusal tells only what the person changed.
    const screen = await openScreen(voss.info, "canvas", id)

    expect((await screen.act("write", { id: "c2", text: "Text and screen." })).result.ok).toBe(true)
    screen.close()
    const late = await baba(id, "remove", "id=c2", "--gen", "2")

    expect(late.exitCode).not.toBe(0)
    expect(late.stdout + late.stderr).toContain("409 Conflict")
    expect(late.stdout + late.stderr).toContain("c2 Two tellings\n   Text and screen.")
    expect(late.stdout + late.stderr).not.toContain("c1 One view")

    const json = JSON.parse((await baba(id, "--full", "--json")).stdout) as { result: { view: { text: { key: string }[]; facts: { cards: unknown[] } } } }

    expect(json.result.view.text.map((part) => part.key)).toEqual(["about", "how", "group c1", "card c1", "card c2", "change"])
    expect(json.result.view.facts.cards).toHaveLength(2)
  })
})
