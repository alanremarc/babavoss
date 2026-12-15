// Stories for the decisions Tribe keeps for the person: root raises one at /members, a question with two to four short
// options; root and members show each option by an exhibit; an enlisted member stands on it in a line; only the person
// picks, as the page sends it; root acts on the pick and closes it. They are kept in decisions.json, which mail and a tab
// write leave alone.
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { action, revealed, run, surface, view, type Args, type Noticed, type Ports, type Saved, type Update } from "../../framework/core/index.ts"
import { defineRoot } from "../../framework/core/root.ts"
import { startRuntime } from "../../framework/core/runtime/runtime.ts"
import { ACTOR_HEADER, endpointFile, SERVICE_HEADER, type Endpoint } from "../../framework/core/runtime/service.ts"
import { readJsonFile } from "../../framework/core/state/json-file.ts"
import { handles } from "../../framework/core/surface/view.ts"
import { DECISIONS_FILE, MEMBERS_FILE, SHELL_FILE, shellKeep } from "../../framework/tribe/src/keep.ts"
import { shell } from "../../framework/tribe/src/surface.ts"

const SEAT = { framing: "the failure: every wait can last forever", task: "Red-team the page.", model: "opus-5.5" }
const OPTIONS = "A name on each command\n+ works in every harness\n- one framework change\n\nSeparate conversations only\n- plain Claude Code cannot run a tribe"
const RAISE = { question: "How does a Claude Code subagent join a tribe?", blocks: "step 3", options: OPTIONS, recommend: 1 }
const AT = "/members/decisions/1"
const memory = (): Pick<Ports<unknown>, "load" | "save"> => {
  let kept: Saved | undefined

  return { load: () => kept, save: (saved) => void (kept = saved) }
}

/** A session with its actors: root, the person, and members by name, each seeing and calling as itself. */
const session = (ports: Pick<Ports<unknown>, "load" | "save"> = memory()) => {
  const r = run(shell({ counter }) as never, ports)
  const heard: Noticed[] = []

  r.notices((notice) => heard.push(notice))

  const actor = (id: string) => ({
    sees: (path: string) => revealed(r.read(path, id)) as Record<string, unknown> | undefined,
    offered: (path: string) => handles(r.read(path, id)),
    call: (path: string, handle: string, args: Args = {}) => r.call(path, handle, args, id),
  })
  const root = actor("agent:s")
  const enlisted = async (...names: string[]) => {
    for (const name of names) expect(await root.call("/members", "enlist", { ...SEAT, name })).toMatchObject({ outcome: "written" })
  }

  return { r, heard, root, person: actor("person"), member: (name: string) => actor(`member:${name}`), enlisted }
}

it("root raises a decision at /members, short enough to read at a glance; the person is told, and / counts it", async () => {
  const { root, person, member, heard, enlisted } = session()

  await enlisted("a")
  expect(root.offered("/members").map((h) => h.name)).toContain("raise")
  expect(await person.call("/members", "raise", RAISE)).toMatchObject({ outcome: "refused", reason: expect.stringContaining("root puts decisions") })
  expect(await member("a").call("/members", "raise", RAISE)).toMatchObject({ outcome: "refused" })
  expect(await root.call("/members", "raise", { ...RAISE, question: "x".repeat(91) })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("at a glance") })
  expect(await root.call("/members", "raise", { ...RAISE, blocks: "b".repeat(61) })).toMatchObject({ outcome: "refused" })
  expect(await root.call("/members", "raise", { ...RAISE, options: "Only one\n+ it is simple" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("two to four options") })
  expect(await root.call("/members", "raise", { ...RAISE, options: `${OPTIONS}\na line that is neither` })).toMatchObject({ outcome: "refused" })
  expect(await root.call("/members", "raise", { ...RAISE, options: OPTIONS.replace("works in every harness", "w".repeat(61)) })).toMatchObject({
    outcome: "refused",
    reason: expect.stringContaining("exhibit"),
  })
  expect(await root.call("/members", "raise", { ...RAISE, recommend: 3 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("1 to 2, or 0") })
  expect(heard).toEqual([])
  expect(await root.call("/members", "raise", RAISE)).toMatchObject({ outcome: "written" })

  expect(heard).toEqual([expect.objectContaining({ text: `A decision for you: ${RAISE.question}`, at: AT, highlight: true })])
  expect(root.sees("/")).toMatchObject({ members: "1 besides root: read /members; 1 decision waits on the person" })
  expect(root.sees("/members")).toMatchObject({ decisions: [{ at: AT, n: 1, question: RAISE.question, picked: "" }], needs: [] })
  expect(person.sees(AT)).toMatchObject({
    question: RAISE.question,
    blocks: "step 3",
    recommend: 1,
    picked: 0,
    closed: false,
    options: [
      { k: 1, label: "A name on each command", gains: ["works in every harness"], costs: ["one framework change"], exhibit: "", stances: [] },
      { k: 2, label: "Separate conversations only", gains: [], costs: ["plain Claude Code cannot run a tribe"], exhibit: "" },
    ],
    against: [],
  })
  expect(root.offered(AT).map((h) => h.name)).toEqual(["exhibit", "stand", "pick", "close"])
})

it("root and members show an option by an exhibit read apart, up to 200 KB; the person shows none", async () => {
  const { root, person, member, enlisted } = session()

  await enlisted("a")
  await root.call("/members", "raise", RAISE)
  expect(await root.call(AT, "exhibit", { n: 1, option: 1, kind: "svg", body: "not a drawing" })).toMatchObject({ outcome: "refused" })
  expect(await root.call(AT, "exhibit", { n: 1, option: 3, kind: "svg", body: "<svg/>" })).toMatchObject({ outcome: "refused", reason: "decision 1 has options 1 to 2" })
  expect(await root.call(AT, "exhibit", { n: 1, option: 2, kind: "link", body: "ftp://x" })).toMatchObject({ outcome: "refused", reason: "a link is an http address" })
  expect(await root.call(AT, "exhibit", { n: 1, option: 2, kind: "html", body: "@notes.html" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("a file's path") })
  expect(await root.call(AT, "exhibit", { n: 1, option: 2, kind: "html", body: "x".repeat(200_001) })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("200000") })
  expect(await person.call(AT, "exhibit", { n: 1, option: 1, kind: "svg", body: "<svg/>" })).toMatchObject({ outcome: "refused", reason: "root and members show options" })
  expect(await root.call(AT, "exhibit", { n: 1, option: 1, kind: "svg", body: "<svg viewBox='0 0 9 9'/>" })).toMatchObject({ outcome: "written" })

  const page = `<p>${"x".repeat(199_990)}</p>`

  expect(await member("a").call(AT, "exhibit", { n: 1, option: 2, kind: "html", body: page })).toMatchObject({ outcome: "written" })
  expect(person.sees(AT)).toMatchObject({ options: [{ k: 1, exhibit: `svg at ${AT}/exhibits/1` }, { k: 2, exhibit: `html at ${AT}/exhibits/2` }] })
  expect(JSON.stringify(person.sees(AT)).length).toBeLessThan(2000)
  expect(person.sees(`${AT}/exhibits/1`)).toEqual({ kind: "svg", body: "<svg viewBox='0 0 9 9'/>" })
  expect(person.sees(`${AT}/exhibits/2`)).toEqual({ kind: "html", body: page })
  expect(person.sees(`${AT}/exhibits/3`)).toBeUndefined()
})

it("an enlisted member stands on a decision in a line the person reads as written; its desk lists the open ones", async () => {
  const { root, person, member, enlisted } = session()

  await enlisted("a", "b")
  await root.call("/members", "raise", RAISE)
  expect(member("a").sees("/members/a")).toMatchObject({ decisions: [{ at: AT, n: 1, question: RAISE.question, picked: "" }] })
  expect(await root.call(AT, "stand", { n: 1, option: 1, text: "mine" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("recommendation") })
  expect(await person.call(AT, "stand", { n: 1, option: 1, text: "mine" })).toMatchObject({ outcome: "refused", reason: "the person picks; members stand" })
  expect(await member("stranger").call(AT, "stand", { n: 1, option: 1, text: "mine" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("stranger is not a member here") })
  expect(await member("a").call(AT, "stand", { n: 1, option: 3, text: "x" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("option is 1 to 2") })
  expect(await member("a").call(AT, "stand", { n: 1, option: 2, text: "y".repeat(91) })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("at a glance") })
  expect(await member("a").call("/members/decisions/2", "stand", { n: 2, option: 1, text: "x" })).toMatchObject({ outcome: "refused", reason: "nothing at /members/decisions/2" })

  expect(await member("a").call(AT, "stand", { n: 1, option: 2, text: "--as is invented; names come from the harness" })).toMatchObject({ outcome: "written" })
  expect(await member("a").call(AT, "stand", { n: 1, option: 0, text: "neither ends a hang" })).toMatchObject({ outcome: "written" })
  expect(await member("b").call(AT, "stand", { n: 1, option: 1, text: "a forgotten name must refuse" })).toMatchObject({ outcome: "written" })
  expect(person.sees(AT)).toMatchObject({
    against: [{ by: "a", text: "neither ends a hang" }],
    options: [{ k: 1, stances: [{ by: "b", text: "a forgotten name must refuse" }] }, { k: 2, stances: [] }],
  })
})

it("only the person picks; a pick waits on root until root closes it, and a closed decision takes nothing more", async () => {
  const { root, person, member, enlisted } = session()

  await enlisted("a")
  await root.call("/members", "raise", RAISE)
  expect(await root.call(AT, "pick", { n: 1, option: 1 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("never pick for them") })
  expect(await member("a").call(AT, "pick", { n: 1, option: 1 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("the person's to pick") })
  expect(await person.call(AT, "pick", { n: 1, option: 3 })).toMatchObject({ outcome: "refused", reason: "decision 1 has options 1 to 2" })
  expect(root.sees("/members")).toMatchObject({ needs: [] })

  expect(await person.call(AT, "pick", { n: 1, option: 2 })).toMatchObject({ outcome: "written" })
  expect(root.sees("/members")).toMatchObject({
    needs: [{ name: "person", why: `picked "Separate conversations only" on decision 1 (${RAISE.question}): act on it, then close it at ${AT}` }],
    decisions: [{ n: 1, picked: "Separate conversations only" }],
  })
  expect(root.sees("/")).toMatchObject({ members: "1 besides root: read /members" })
  expect(await person.call(AT, "pick", { n: 1, option: 1 })).toMatchObject({ outcome: "written" })

  expect(await member("a").call(AT, "close", { n: 1 })).toMatchObject({ outcome: "refused", reason: "root closes decisions" })
  expect(await person.call(AT, "close", { n: 1 })).toMatchObject({ outcome: "refused", reason: "root closes decisions" })
  expect(await root.call(AT, "close", { n: 1 })).toMatchObject({ outcome: "written" })
  expect(root.sees("/members")).toMatchObject({ needs: [], decisions: [], earlier: [{ at: AT, n: 1, picked: "A name on each command" }] })
  expect(member("a").sees("/members/a")).toMatchObject({ decisions: [] })
  expect(person.sees(AT)).toMatchObject({ closed: true, picked: 1 })
  expect(root.offered(AT)).toEqual([])
  expect(await person.call(AT, "pick", { n: 1, option: 2 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("offered: nothing") })
  expect(await root.call(AT, "close", { n: 1 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("offered: nothing") })
})

it("no member is named decisions, where the decisions stand", async () => {
  const { root } = session()

  expect(await root.call("/members", "enlist", { ...SEAT, name: "decisions" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("not root, person, all or decisions") })
  expect(root.sees("/members/decisions")).toBeUndefined()
})

const temp = () => mkdtempSync(join(tmpdir(), "decisions-"))

/** A tab's surface with one action, to tell a tab's write from the decisions'. */
const counter = surface<{ n: number }, never, never>({
  description: "counts",
  init: () => ({ n: 0 }),
  update: (m, msg) => (msg.kind === "call" ? pages.update(m, msg) : { model: m }),
  view: (m, path) => pages.view(m, path),
  run: async () => {},
  failed: () => {
    throw new Error("no commands")
  },
})
const bump = action({ name: "bump", description: "add", subject: {}, inputs: {}, update: (m: { n: number }): Update<{ n: number }, never> => ({ model: { n: m.n + 1 } }) })
const pages = view([bump], { "/": (m) => ({ n: m.n, bump: bump.bind({}) }) })

it("keeps the decisions in decisions.json, which neither mail nor a tab write rewrites; a session kept before loads with none", async () => {
  const dir = temp()
  const first = run(shell({ counter }), shellKeep(dir))

  await first.call("/", "open", { surface: "counter" }, "agent:s")
  await first.call("/members", "enlist", { ...SEAT, name: "a" }, "agent:s")
  expect(readdirSync(dir).sort()).toEqual([MEMBERS_FILE, SHELL_FILE, "tabs"])
  await first.call("/members", "raise", RAISE, "agent:s")
  await first.call(AT, "exhibit", { n: 1, option: 1, kind: "html", body: `<p>${"x".repeat(199_990)}</p>` }, "agent:s")

  const was = statSync(join(dir, DECISIONS_FILE)).mtimeMs

  expect(JSON.parse(await Bun.file(join(dir, DECISIONS_FILE)).text())).toMatchObject({ decisions: [{ n: 1, question: RAISE.question }] })
  expect(await Bun.file(join(dir, SHELL_FILE)).text()).not.toContain(RAISE.question)
  expect(await Bun.file(join(dir, MEMBERS_FILE)).text()).not.toContain(RAISE.question)
  await Bun.sleep(20)
  await first.call("/members", "say", { to: "a", text: "Go." }, "agent:s")
  await first.call("/counter", "bump", {}, "agent:s")
  await first.call("/members/a", "rest", { state: "done", on: "", note: "", heard: 1 }, "member:a")
  expect(statSync(join(dir, DECISIONS_FILE)).mtimeMs).toBe(was)
  await first.call(AT, "stand", { n: 1, option: 1, text: "keep it" }, "member:a")
  expect(statSync(join(dir, DECISIONS_FILE)).mtimeMs).toBeGreaterThan(was)
  await first.stop()

  const again = run(shell({ counter }), shellKeep(dir))
  const restored = statSync(join(dir, DECISIONS_FILE)).mtimeMs

  expect(again.read(AT, "person")).toMatchObject({ question: RAISE.question, options: [{ k: 1, exhibit: `html at ${AT}/exhibits/1`, stances: [{ by: "a", text: "keep it" }] }, { k: 2 }] })
  await again.call("/counter", "bump", {}, "agent:s")
  expect(statSync(join(dir, DECISIONS_FILE)).mtimeMs).toBe(restored)
  await again.stop()

  const before = temp()

  writeFileSync(join(before, SHELL_FILE), JSON.stringify({ tabs: [], next: 4 }))

  const old = run(shell({}), shellKeep(before))

  expect(old.read("/members", "agent:s")).toMatchObject({ decisions: [], earlier: [] })
  expect(readdirSync(before)).toEqual([SHELL_FILE])
  await old.stop()
  for (const each of [dir, before]) rmSync(each, { recursive: true, force: true })
})

const closes: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const close of closes.splice(0)) await close()
})

it("the person picks through the door as the page sends it; an agent that claims to be the person is refused", async () => {
  const dir = temp()
  const root = defineRoot({ name: "decided", ui: dir, surface: shell({ counter }) })

  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "1" }))

  const runtime = await startRuntime(root, ["--session", "S"], { entry: join(dir, "scripts/open.ts"), env: { BABAVOSS_HOME: dir }, watch: [], log: () => {}, exit: () => {} })

  if (!runtime) throw new Error("not started")
  closes.push(async () => {
    await runtime.close()
    rmSync(dir, { recursive: true, force: true })
  })

  const endpoint = readJsonFile<Endpoint>(endpointFile(join(dir, "sessions", "S", "decided")))!
  const origin = `http://127.0.0.1:${runtime.port}`
  const agent = async (path: string, actor: string, call?: unknown) =>
    (
      await fetch(`${origin}${path}`, {
        method: call ? "POST" : "GET",
        headers: { accept: "text/plain", [SERVICE_HEADER]: endpoint.token, [ACTOR_HEADER]: actor },
        ...(call ? { body: JSON.stringify(call) } : {}),
      })
    ).text()
  // As framework/ui/client.ts sends a call from the page: JSON, no token, from the session's own origin.
  const page = async (path: string, handle: string, args: Args) =>
    (
      await fetch(`${origin}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", origin, "sec-fetch-site": "same-origin" },
        body: JSON.stringify({ handle, args }),
      })
    ).json()

  expect(await agent("/members", "agent:S", { handle: "raise", args: { ...RAISE, recommend: "1" } })).not.toContain("refused")
  expect(await agent(AT, "agent:S", { handle: "pick", args: { n: "1", option: "1" } })).toContain("never pick for them")
  expect(await agent(AT, "person", { handle: "pick", args: { n: "1", option: "1" } })).toContain("never pick for them")
  expect(await page(AT, "pick", { n: 1, option: 2 })).toMatchObject({ outcome: "written", view: { picked: 2 } })

  const roster = await agent("/members", "agent:S")

  expect(roster).toContain('picked \\"Separate conversations only\\" on decision 1')
  expect(await agent(AT, "agent:S", { handle: "close", args: { n: "1" } })).not.toContain("refused")
  expect(await page(AT, "pick", { n: 1, option: 1 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("offered: nothing") })
})
