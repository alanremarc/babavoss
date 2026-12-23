// End-to-end black-box runtime verification across the Go `baba` binary, the QuickJS VM, a browser tab as a screen, live reload, held host calls, audit, and the agent journal

import { afterEach, describe, expect, it } from "bun:test"
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ApiBabasResponse, ApiHeldCallsResponse, AuditEvent, SavedBaba } from "../../sdk/contracts/index.ts"
import { fetchFromBaba, openScreen, pollUntil, REPO_ROOT, runBaba, startVoss, type RunningVoss } from "../support/voss.ts"

/** The test program every spec here runs, built by `bun run build:skills`. */
const NOTES = join(REPO_ROOT, "tests", "fixtures", "notes")
const tempDirs: string[] = []
const running: RunningVoss[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

afterEach(async () => {
  while (running.length > 0) {
    await running.pop()!.stop()
  }
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe("Baba Studio Go binary E2E runtime", () => {
  it("opens a baba -> an agent acts and it is saved -> a browser tab shows it + notice -> 409 conflict -> held call approve + decline -> close & resume -> audit diagnose -> live reload & bootId rotation", async () => {
    const dataDir = await makeTempDir("baba-e2e-home-")
    const home = await makeTempDir("baba-e2e-dir-")

    await cp(NOTES, join(home, "skills", "notes"), { recursive: true })

    const voss = await startVoss({ dataDir, home })
    running.push(voss)
    const { info } = voss
    expect(info.port).toBeGreaterThan(0)

    // 1. Open a baba without a browser -> it gets a babaId -> act -> its state.json in the home
    const openNotes = await runBaba(["open", "notes", "--json", "--home", home], {
      dataDir,
      cwd: home,
    })
    expect(openNotes.exitCode).toBe(0)
    const notesBaba = JSON.parse(openNotes.stdout) as { babaId: string; status: string; skill: string }
    expect(notesBaba.skill).toBe("notes")
    expect(notesBaba.status).toBe("awake")
    const notesBabaId = notesBaba.babaId

    const coldView = await runBaba([notesBabaId, "/"], { dataDir, cwd: home })
    expect(coldView.exitCode).toBe(0)
    expect(coldView.stdout).toContain(`notes (${notesBabaId}) / (gen 0)`)
    expect(coldView.stdout).toContain("add(text:string")

    const act1 = await runBaba([notesBabaId, "add", "text=Architecture", "--gen", "0"], { dataDir, cwd: home })
    expect(act1.exitCode).toBe(0)
    expect(act1.stdout).toContain(`200 OK notes (${notesBabaId}) (gen 1)`)

    const savePath = join(home, ".baba", "babas", notesBabaId, "state.json")
    const saved1 = JSON.parse(await readFile(savePath, "utf8")) as SavedBaba
    expect(saved1.schemaVersion).toBe(1)
    expect(saved1.babaId).toBe(notesBabaId)
    expect(saved1.skill).toBe("notes")
    expect(saved1.gen).toBe(1)
    expect(saved1.form).toBe("notes/1")
    expect(saved1.version).toMatch(/^[0-9a-f]{64}$/)
    expect((saved1.state as { notes: string[] }).notes).toEqual(["Architecture"])

    // A second baba of the skill works on its own, with -e batching and a quiet pick
    const openOther = await runBaba(["open", "notes", "--json", "--home", home], {
      dataDir,
      cwd: home,
    })
    expect(openOther.exitCode).toBe(0)
    const otherBabaId = (JSON.parse(openOther.stdout) as { babaId: string }).babaId
    expect(otherBabaId).not.toBe(notesBabaId)

    const batch = await runBaba(
      ["--gen", "0", "-e", `${otherBabaId} add text="Audit gate"`, "-e", `${otherBabaId} pick n=1`, "-e", `${otherBabaId} /`],
      { dataDir, cwd: home },
    )
    expect(batch.exitCode).toBe(0)
    expect(batch.stdout).toContain(`200 OK notes (${otherBabaId}) (gen 1)`)
    expect(batch.stdout).toContain(`200 OK notes (${otherBabaId}) (gen 1, quiet)`)
    expect(batch.stdout).toContain("Audit gate")

    // 2. A browser tab joins notesBabaId as a screen -> same running baba, same state + a notice for the agent
    const browserTab = await openScreen(info, "notes", notesBabaId)
    const shown = await browserTab.view("/")
    expect(shown.gen).toBe(1)
    expect(shown.view.facts.own).toEqual(["Architecture"])

    // Confirm `baba list` says that the baba is shown, and that the person opened it
    const babasAfterOpen = await runBaba(["list"], { dataDir, cwd: home })
    expect(babasAfterOpen.exitCode).toBe(0)
    expect(babasAfterOpen.stdout).toContain(`notice: opened by person: notes (${notesBabaId})`)
    expect(babasAfterOpen.stdout).toContain(`${notesBabaId}  notes  [shown]  gen=1`)

    // The person adds a note live in the browser tab (advances gen 1 -> 2)
    const humanEdit = await browserTab.act("add", { text: "Human note" })
    expect(humanEdit.result.ok).toBe(true)
    expect(humanEdit.gen).toBe(2)

    // 3. Stale --gen 1 returns exit code 3 (409 Conflict with net diff)
    const staleAct = await runBaba([notesBabaId, "add", "text=Stale agent note", "--gen", "1"], { dataDir, cwd: home })
    expect(staleAct.exitCode).toBe(3)
    expect(staleAct.stdout).toContain(`409 Conflict notes (${notesBabaId}): expected gen 1, current gen 2`)
    expect(staleAct.stdout).toContain("Human note")

    // Agent adapts with current gen 2 -> the running baba changes, and the tab with it (gen 2 -> 3)
    const liveAgentAct = await runBaba([notesBabaId, "add", "text=Agent note", "--gen", "2"], { dataDir, cwd: home })
    expect(liveAgentAct.exitCode).toBe(0)
    expect(liveAgentAct.stdout).toContain(`200 OK notes (${notesBabaId}) (gen 3)`)

    expect((await browserTab.view("/")).view.facts.own).toEqual(["Architecture", "Human note", "Agent note"])

    // 4. A change runs by default without asking
    const addShared = (text: string, gen: number) =>
      runBaba([notesBabaId, "add", "to=shared", `text=${text}`, "--gen", String(gen)], { dataDir, cwd: home })
    const blueprintFile = join(home, ".baba", "blueprints", "notes.json")

    const changed = await addShared("one", 3)
    expect(changed.exitCode).toBe(0)
    expect(changed.stdout).toContain(`200 OK notes (${notesBabaId}) (gen 4)`)
    expect(await readFile(blueprintFile, "utf8")).toContain('"one"')

    // Ask before an agent changes anything -> the act is held, says so, and finishes once approved
    const askRes = await voss.api("/__api/settings", {
      method: "PATCH",
      body: JSON.stringify({ layer: "local", homeDir: home, calls: { kinds: { change: { agent: "ask" } } } }),
    })
    expect(askRes.status).toBe(200)

    const answerHeldCall = async (approve: boolean): Promise<void> => {
      const { data } = await voss.api<ApiHeldCallsResponse>("/__api/calls")
      expect(data.calls.map((c) => [c.label, c.kind, c.cause.actor])).toEqual([["Change blueprint state", "change", "agent"]])
      const answered = await voss.api<ApiHeldCallsResponse>(`/__api/calls/${data.calls[0]!.id}`, {
        method: "POST",
        body: JSON.stringify({ approve }),
      })
      expect(answered.status).toBe(200)
      expect(answered.data.calls).toEqual([])
    }
    const readSavedGen = async (): Promise<number> => (JSON.parse(await readFile(savePath, "utf8")) as SavedBaba).gen

    const held = await addShared("two", 4)
    expect(held.exitCode).toBe(4)
    expect(held.stdout).toContain(`202 Waiting notes (${notesBabaId})`)
    expect(held.stdout).toContain("Change blueprint state")
    await answerHeldCall(true)
    await pollUntil(async () => (await readSavedGen()) === 5)

    // Declining the next one leaves the baba as it was
    expect((await addShared("three", 5)).exitCode).toBe(4)
    await answerHeldCall(false)
    await pollUntil(async () => {
      const audit = await readFile(join(dataDir, "state", "audit", `${notesBabaId}.jsonl`), "utf8")

      return audit.includes('"outcome":"declined"')
    })
    expect(await readSavedGen()).toBe(5)
    expect(await readFile(blueprintFile, "utf8")).not.toContain("three")

    // 5. Close the browser tab -> the baba runs on, on no screen, and the agent hears that the person left
    browserTab.close()
    const statusNow = async (): Promise<string | undefined> => {
      const { data } = await voss.api<ApiBabasResponse>("/__api/babas?all=1&peek=1")

      return data.babas.find((p) => p.babaId === notesBabaId)?.status
    }
    await pollUntil(async () => (await statusNow()) === "awake")

    const afterTab = await runBaba(["list"], { dataDir, cwd: home })
    expect(afterTab.exitCode).toBe(0)
    expect(afterTab.stdout).toContain(`notice: closed by person: notes (${notesBabaId})`)
    expect(afterTab.stdout).toContain(`${notesBabaId}  notes  [awake]  gen=5`)

    // Close it -> its state stays in the home -> visible in `baba list --all` and resumable!
    expect((await runBaba(["close", notesBabaId], { dataDir, cwd: home })).exitCode).toBe(0)
    expect(await statusNow()).toBe("asleep")
    const allBabas = await runBaba(["list", "--all"], { dataDir, cwd: home })
    expect(allBabas.exitCode).toBe(0)
    expect(allBabas.stdout).toContain(`${notesBabaId}  notes  [asleep]  gen=5`)

    // Read the sleeping baba -> it goes on from its saved state
    const resumedView = await runBaba([notesBabaId, "/own/3", "--full"], { dataDir, cwd: home })
    expect(resumedView.exitCode).toBe(0)
    expect(resumedView.stdout).toContain(`notes (${notesBabaId}) /own/3 (gen 5)`)
    expect(resumedView.stdout).toContain("Agent note")

    // 6. Audit JSONL captures views, actions, host calls, and what woke or ended the baba; diagnose analyzes them
    const auditPath = join(dataDir, "state", "audit", `${notesBabaId}.jsonl`)
    const rawAudit = await readFile(auditPath, "utf8")
    const events = rawAudit
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as AuditEvent)

    const kinds = new Set(events.map((e) => e.kind))
    expect(kinds.has("view")).toBe(true)
    expect(kinds.has("act")).toBe(true)
    expect(kinds.has("call")).toBe(true)
    expect(kinds.has("baba")).toBe(true)

    const diagRes = await runBaba(["diagnose", notesBabaId], { dataDir, cwd: home })
    expect(diagRes.exitCode).toBe(0)
    expect(diagRes.stdout).toContain("audit events:")

    // 7. Live reload triggered by editing a watched skill's dist/blueprint.js preserves state & gen
    const probeDir = join(home, "skills", "probe")
    await mkdir(join(probeDir, "dist"), { recursive: true })
    await writeFile(
      join(probeDir, "blueprint.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "probe",
        version: "0.1.0",
        description: "Probe live reload",
        entry: "./blueprint.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    const makeProbeBundle = (ver: string) => `let count = 0;
window.__baba = {
  form: "test/1",
  view: (route) => ({ route, title: "Probe ${ver}", facts: { count, ver: "${ver}" }, actions: [{ name: "bump", description: "Bump" }] }),
  act: (action) => { if (action !== "bump") return { ok: false, status: 422, reason: "bad" }; count += 1; return { ok: true }; },
  dump: () => ({ count }),
  boot: (found) => { const s = found?.body; if (s && typeof s.count === "number") count = s.count; },
};
`
    await writeFile(join(probeDir, "dist", "blueprint.js"), makeProbeBundle("v1"), "utf8")
    await writeFile(
      join(probeDir, "dist", "index.html"),
      `<!doctype html><html><head><title>probe</title></head><body></body></html>\n`,
      "utf8",
    )

    const openProbe = await runBaba(["open", "probe", "--json", "--home", home], {
      dataDir,
      cwd: home,
    })
    expect(openProbe.exitCode).toBe(0)
    const probeBabaId = (JSON.parse(openProbe.stdout) as { babaId: string }).babaId

    const bumpProbe = await runBaba([probeBabaId, "bump", "--gen", "0"], { dataDir, cwd: home })
    if (bumpProbe.exitCode !== 0) {
      throw new Error(`bumpProbe failed (${bumpProbe.exitCode}): stdout=${bumpProbe.stdout} stderr=${bumpProbe.stderr}`)
    }

    await writeFile(join(probeDir, "dist", "blueprint.js"), makeProbeBundle("v2"), "utf8")
    await pollUntil(async () => {
      const checkView = await runBaba([probeBabaId, "/", "--full", "--json"], { dataDir, cwd: home })
      if (checkView.exitCode !== 0) {
        return false
      }
      const parsed = JSON.parse(checkView.stdout) as { result?: { view?: { facts?: { ver?: string; count?: number } } } }

      return parsed.result?.view?.facts?.ver === "v2" && parsed.result?.view?.facts?.count === 1
    }, 8_000)

    // 8. Unauthenticated /__api/ping exposes bootId (matching Studio bootstrap + embedded SPA assets) while /__api/status stays 401;
    //    restarting the voss rotates bootId and still serves the saved babas of every home
    const ping1 = await fetch(`http://127.0.0.1:${info.port}/__api/ping`)
    expect(ping1.status).toBe(200)
    const ping1Body = (await ping1.json()) as { ok: boolean; bootId: string; version: string }
    expect(ping1Body.ok).toBe(true)
    expect(ping1Body.bootId).toBeTruthy()

    const studioHtml = await (await fetch(`http://127.0.0.1:${info.port}/`)).text()
    expect(studioHtml).toContain(`"bootId":"${ping1Body.bootId}"`)
    expect(studioHtml).toContain("__STUDIO__")

    const [studioJs, studioCss] = await Promise.all([
      fetch(`http://127.0.0.1:${info.port}/__studio/main.js`),
      fetch(`http://127.0.0.1:${info.port}/__studio/styles.css`),
    ])
    expect(studioJs.status).toBe(200)
    expect((await studioJs.text()).length).toBeGreaterThan(1000)
    expect(studioCss.status).toBe(200)
    expect(await studioCss.text()).toContain("--theme-hue")

    const unauthStatus = await fetch(`http://127.0.0.1:${info.port}/__api/status`)
    expect(unauthStatus.status).toBe(401)

    await voss.stop()
    running.pop()

    const restarted = await startVoss({ dataDir, home: tmpdir() })
    running.push(restarted)
    const ping2Body = (await (await fetch(`http://127.0.0.1:${restarted.info.port}/__api/ping`)).json()) as {
      ok: boolean
      bootId: string
    }
    expect(ping2Body.ok).toBe(true)
    expect(ping2Body.bootId).not.toBe(ping1Body.bootId)

    // A saved baba is found through its own home, whichever home the voss was started for
    const recoveredBaba = await fetchFromBaba(restarted.info, "notes", notesBabaId)
    expect(recoveredBaba.status).toBe(200)
    expect(await recoveredBaba.text()).toContain(`"babaId":"${notesBabaId}"`)
  }, 30_000)

  it("opens Baba Studio on the current home via `baba open` and says whether the voss is temporary or installed", async () => {
    const dataDir = await makeTempDir("baba-e2e-open-home-")
    const home = await makeTempDir("baba-e2e-open-dir-")

    const voss = await startVoss({ dataDir, home })
    running.push(voss)
    const { info } = voss

    const jsonRes = await runBaba(["open", "--json", "--home", home], { dataDir, cwd: home })
    expect(jsonRes.exitCode).toBe(0)
    const payload = JSON.parse(jsonRes.stdout) as {
      home: { slug: string; path: string }
      studioUrl: string
      vossUrl: string
      mode: string
      serviceInstalled: boolean
    }
    expect(payload.home.path).toBe(home)
    expect(payload.studioUrl).toBe(`http://localhost:${info.port}/${payload.home.slug}`)
    expect(payload.vossUrl).toBe(`http://localhost:${info.port}/`)
    expect(payload.mode).toBe("temporary")
    expect(payload.serviceInstalled).toBe(false)

    const textRes = await runBaba(["open", "--home", home], { dataDir, cwd: home })
    expect(textRes.exitCode).toBe(0)
    expect(textRes.stdout).toContain(`studio:  ${payload.studioUrl}`)
    expect(textRes.stdout).toMatch(/^voss: +temporary/m)
    expect(textRes.stdout).toContain(`homes:   ${payload.vossUrl}`)

    await voss.stop()
    running.pop()

    const serviceVoss = await startVoss({
      dataDir,
      home,
      extraEnv: { BABAVOSS_MODE: "service" },
    })
    running.push(serviceVoss)

    const installedRes = await runBaba(["open", "--home", home], { dataDir, cwd: home })
    expect(installedRes.exitCode).toBe(0)
    expect(installedRes.stdout).toMatch(/^voss: +installed/m)
    expect(installedRes.stdout).not.toContain("homes:   ")
  }, 20_000)

  it("runs several babas of one skill, rejects a bare skill name, and keeps reset and undo per baba", async () => {
    const dataDir = await makeTempDir("baba-e2e-reset-home-")
    const home = await makeTempDir("baba-e2e-reset-dir-")
    await cp(NOTES, join(home, "skills", "notes"), { recursive: true })

    const voss = await startVoss({ dataDir, home })
    running.push(voss)

    // Opening without --id twice makes two babas
    const open1 = await runBaba(["open", "notes", "--json", "--home", home], { dataDir, cwd: home })
    expect(open1.exitCode).toBe(0)
    const p1 = JSON.parse(open1.stdout) as { babaId: string; resumed: boolean }
    expect(p1.babaId).toMatch(/^notes-[0-9a-f]{8}$/)
    expect(p1.resumed).toBe(false)

    const open2 = await runBaba(["open", "notes", "--json", "--home", home], { dataDir, cwd: home })
    expect(open2.exitCode).toBe(0)
    const p2 = JSON.parse(open2.stdout) as { babaId: string; resumed: boolean }
    expect(p2.babaId).toMatch(/^notes-[0-9a-f]{8}$/)
    expect(p2.babaId).not.toBe(p1.babaId)
    expect(p2.resumed).toBe(false)

    // Explicit --id makes a baba, and wakes the same one again
    const named1 = await runBaba(["open", "notes", "--id", "notes-named", "--json", "--home", home], { dataDir, cwd: home })
    expect(named1.exitCode).toBe(0)
    const named2 = await runBaba(["open", "notes", "--id", "notes-named", "--json", "--home", home], { dataDir, cwd: home })
    expect(named2.exitCode).toBe(0)
    expect((JSON.parse(named2.stdout) as { resumed: boolean }).resumed).toBe(true)

    // Bare skill name is rejected and lists the babas of the skill
    const bareView = await runBaba(["notes", "/", "--home", home], { dataDir, cwd: home })
    expect(bareView.exitCode).not.toBe(0)
    const bareMsg = `${bareView.stdout}${bareView.stderr}`
    expect(bareMsg).toContain("skill name")
    expect(bareMsg).toContain(p1.babaId)
    expect(bareMsg).toContain(p2.babaId)

    // Explicit babaId reaches the first baba alone
    const view0 = await runBaba([p1.babaId, "/", "--home", home], { dataDir, cwd: home })
    expect(view0.exitCode).toBe(0)
    expect(view0.stdout).toContain(`notes (${p1.babaId}) / (gen 0)`)

    const createAct = await runBaba([p1.babaId, "add", "text=Kept note", "--gen", "0", "--home", home], { dataDir, cwd: home })
    expect(createAct.exitCode).toBe(0)
    expect(createAct.stdout).toContain(`200 OK notes (${p1.babaId}) (gen 1)`)

    // The second baba stays at gen 0
    const otherView = await runBaba([p2.babaId, "/", "--home", home], { dataDir, cwd: home })
    expect(otherView.exitCode).toBe(0)
    expect(otherView.stdout).toContain(`notes (${p2.babaId}) / (gen 0)`)

    // Reset clears the state, keeps it for an undo, and advances gen monotonically (1 -> 2)
    const resetRes = await runBaba(["reset", p1.babaId, "--json", "--home", home], { dataDir, cwd: home })
    expect(resetRes.exitCode).toBe(0)
    const resetBody = JSON.parse(resetRes.stdout) as { gen: number; canUndo: boolean }
    expect(resetBody.gen).toBe(2)
    expect(resetBody.canUndo).toBe(true)

    // Stale gen 1 after reset must fail with exit 3 (409 Conflict)
    const staleAct = await runBaba([p1.babaId, "add", "text=Stale", "--gen", "1", "--home", home], { dataDir, cwd: home })
    expect(staleAct.exitCode).toBe(3)
    expect(staleAct.stdout).toContain("409 Conflict")

    // Undo brings back the note at a newer gen than the reset left
    const undoRes = await runBaba(["undo", p1.babaId, "--json", "--home", home], { dataDir, cwd: home })
    expect(undoRes.exitCode).toBe(0)
    const undoBody = JSON.parse(undoRes.stdout) as { gen: number; canUndo: boolean }
    expect(undoBody.gen).toBe(4)
    expect(undoBody.canUndo).toBe(false)

    const restoredView = await runBaba([p1.babaId, "/", "--full", "--home", home], { dataDir, cwd: home })
    expect(restoredView.exitCode).toBe(0)
    expect(restoredView.stdout).toContain("Kept note")
    expect(restoredView.stdout).toContain("(gen 4)")
  }, 20_000)

  it("invites the agent to journal on a refusal loop and keeps the entry in the runtime dataDir, not in the home", async () => {
    const dataDir = await makeTempDir("baba-e2e-journal-home-")
    const home = await makeTempDir("baba-e2e-journal-dir-")
    const skillDir = join(home, "skills", "picky")
    await mkdir(join(skillDir, "dist"), { recursive: true })
    await writeFile(
      join(skillDir, "blueprint.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "picky",
        version: "0.1.0",
        description: "Refuses everything but ok",
        entry: "./blueprint.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    await writeFile(
      join(skillDir, "dist", "blueprint.js"),
      `let count = 0;
window.__baba = {
  form: "test/1",
  view: (route) => ({ route, title: "Picky", facts: { count }, actions: [{ name: "ok", description: "Ok" }, { name: "save", description: "Save" }] }),
  act: (action) => { if (action !== "ok") return { ok: false, status: 422, reason: "title is required" }; count += 1; return { ok: true }; },
  dump: () => ({ count }),
  boot: (found) => { const s = found?.body; if (s && typeof s.count === "number") count = s.count; },
};
`,
      "utf8",
    )
    await writeFile(
      join(skillDir, "dist", "index.html"),
      `<!doctype html><html><head><title>picky</title></head><body></body></html>\n`,
      "utf8",
    )

    const voss = await startVoss({ dataDir, home })
    running.push(voss)

    const open = await runBaba(["open", "picky", "--json", "--home", home], { dataDir, cwd: home })
    expect(open.exitCode).toBe(0)
    const babaId = (JSON.parse(open.stdout) as { babaId: string }).babaId

    // The invite appears once, on the refusal that completes the loop, not before and not after
    const refusals: string[] = []
    for (let i = 0; i < 4; i++) {
      const res = await runBaba([babaId, "save", "--gen", "0"], { dataDir, cwd: home })
      expect(res.exitCode).not.toBe(0)
      refusals.push(res.stdout + res.stderr)
    }
    expect(refusals.map((out) => out.includes(`baba ${babaId} journal`))).toEqual([false, false, true, false])

    const write = await runBaba([babaId, "journal", "save refused 'title is required'", "but no action sets a title"], {
      dataDir,
      cwd: home,
    })
    expect(write.exitCode).toBe(0)
    expect(write.stdout).toContain("journaled for picky (after act save 422)")

    const journals = join(dataDir, "state", "journals")
    const file = join(journals, (await readdir(journals))[0] ?? "missing")
    expect(await Bun.file(join(home, ".baba", "journal.local.json")).exists()).toBe(false)
    const stored = JSON.parse(await readFile(file, "utf8")) as {
      schemaVersion: number
      entries: { text: string; skill: string; babaId: string; actor: string; after?: { target: string; outcome: string; reason?: string } }[]
    }
    expect(stored.schemaVersion).toBe(1)
    expect(stored.entries).toHaveLength(1)
    expect(stored.entries[0]).toMatchObject({
      text: "save refused 'title is required' but no action sets a title",
      skill: "picky",
      babaId,
      actor: "agent",
      after: { target: "save", outcome: "422", reason: "title is required" },
    })
    expect(await Bun.file(join(dataDir, "state", "journal.json")).exists()).toBe(false)

    const read = await runBaba(["picky", "journal"], { dataDir, cwd: home })
    expect(read.exitCode).toBe(0)
    expect(read.stdout).toContain(file)
    expect(read.stdout).toContain("but no action sets a title")
    expect(read.stdout).toContain("after act save 422")

    const empty = await runBaba([babaId, "journal", "   "], { dataDir, cwd: home })
    expect(empty.exitCode).not.toBe(0)
  }, 20_000)

  it("makes a page a screen of its baba through the script the voss puts into it", async () => {
    const dataDir = await makeTempDir("baba-e2e-screen-data-")
    const home = await makeTempDir("baba-e2e-screen-home-")
    const dir = join(home, ".agents", "skills", "count")
    await mkdir(join(dir, "dist"), { recursive: true })
    await writeFile(join(dir, "SKILL.md"), "---\nname: count\ndescription: count\n---\n\n# Count\n")
    await writeFile(join(dir, "blueprint.json"), JSON.stringify({ schemaVersion: 1, name: "count", version: "0.1.0", description: "Count", entry: "./blueprint.ts", dist: "./dist" }))
    await writeFile(join(dir, "dist", "index.html"), `<!doctype html><html><head></head><body></body></html>`)
    await writeFile(
      join(dir, "dist", "blueprint.js"),
      `let n = 0
window.__baba = {
  form: "test/1",
  view: (route) => ({ route, title: "Count", facts: { n }, actions: [{ name: "inc", description: "Add one" }] }),
  act: (name) => name === "inc" ? (n++, { ok: true, summary: "n=" + n }) : { ok: false, status: 422, reason: "no such action" },
  dump: () => ({ n }),
  boot: (found) => { if (found) n = found.body.n },
}
`,
    )
    const voss = await startVoss({ dataDir, home })
    running.push(voss)
    const run = (...args: string[]) => runBaba([...args, "--home", home], { dataDir, cwd: home })
    const fromBaba = (path: string) => fetchFromBaba(voss.info, "count", "count-one", path)
    const status = async () => (await voss.api<ApiBabasResponse>("/__api/babas?all=1&peek=1")).data.babas.find((b) => b.babaId === "count-one")?.status

    expect((await run("open", "count", "--id", "count-one")).exitCode).toBe(0)
    expect((await run("count-one", "inc", "--gen", "0")).exitCode).toBe(0)

    // The page gets the script of a screen, and no program: the voss runs that.
    const html = await (await fromBaba("/")).text()
    const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!).find((code) => code.includes("__babaScreen"))
    expect(script).toBeTruthy()
    expect(await (await fromBaba("/blueprint.js")).text()).not.toContain("__baba")

    interface Shown {
      readonly gen: number
      readonly view?: { readonly facts: { readonly n: number }; readonly actions: readonly unknown[] }
      readonly result?: { readonly ok: boolean; readonly reason?: string }
    }
    interface PageScreen {
      readonly gen: number
      view(route?: string): Promise<Shown>
      act(action: string, payload?: unknown): Promise<Shown>
      subscribe(listener: (event: Shown) => void): () => void
    }
    const page: { addEventListener(): void; __babaScreen?: PageScreen; __baba?: unknown } = { addEventListener() {} }
    new Function("window", script!)(page)
    const screen = page.__babaScreen!
    const heard: number[] = []
    screen.subscribe((event) => heard.push(event.gen))

    const first = await screen.view("/")
    expect([first.gen, first.view?.facts.n]).toEqual([1, 1])
    expect(first.view?.actions).toHaveLength(1)
    expect(page.__baba).toBeUndefined()
    expect(await status()).toBe("shown")

    // The agent changes the baba, and the page hears of it.
    expect((await run("count-one", "inc", "--gen", "1")).exitCode).toBe(0)
    await pollUntil(() => heard.includes(2))

    // The person acts through the page, in the same running program.
    const acted = await screen.act("inc")
    expect([acted.gen, acted.result?.ok, acted.view?.facts.n]).toEqual([3, true, 3])
    expect((await screen.act("nope")).result).toMatchObject({ ok: false, reason: "no such action" })
    expect((await run("count-one", "/", "--full")).stdout).toContain("(gen 3)")

    // Put to sleep, the baba ends the page's connection, and the page's requests fail at once.
    expect((await run("close", "count-one")).exitCode).toBe(0)
    await pollUntil(async () => screen.view("/").then(() => false, () => true))
    expect(await status()).toBe("asleep")
  })
})
