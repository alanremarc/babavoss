// Stories for a session's members, as Tribe keeps them: root enlists members with a framing and a task at /members; a
// member reads its desk and rests at /members/NAME before it stops, and a rest that nothing could end is refused; who
// needs root is read from how things stand. The members and their mail are kept beside shell.json, and a member's wait
// ends on mail to it, not on mail to another. A member's sheet reads the mail to it and by it.
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { action, revealed, run, surface, view, type Args, type Ports, type Saved, type Update } from "../../framework/core/index.ts"
import { defineRoot } from "../../framework/core/root.ts"
import { startRuntime } from "../../framework/core/runtime/runtime.ts"
import { ACTOR_HEADER, endpointFile, SERVICE_HEADER, type Endpoint } from "../../framework/core/runtime/service.ts"
import { readJsonFile } from "../../framework/core/state/json-file.ts"
import { handles } from "../../framework/core/surface/view.ts"
import { MEMBERS_FILE, SHELL_FILE, shellKeep } from "../../framework/tribe/src/keep.ts"
import { shell } from "../../framework/tribe/src/surface.ts"

const SEAT = { name: "stall-hunter", framing: "the failure: every wait can last forever", task: "Red-team the page. Done when seven are pinned.", model: "opus-5.5" }
const resting = { state: "done", on: "", note: "", heard: 0 }
const memory = (): Pick<Ports<unknown>, "load" | "save"> => {
  let kept: Saved | undefined

  return { load: () => kept, save: (saved) => void (kept = saved) }
}

/** A session with its actors: root, the person, and members by name, each seeing and calling as itself. */
const session = (ports: Pick<Ports<unknown>, "load" | "save"> = memory(), options: Parameters<typeof shell>[1] = {}) => {
  const r = run(shell({}, options) as never, ports)
  const actor = (id: string) => ({
    sees: (path: string) => revealed(r.read(path, id)) as Record<string, unknown> | undefined,
    offered: (path: string) => handles(r.read(path, id)),
    call: (path: string, handle: string, args: Args = {}) => r.call(path, handle, args, id),
  })

  return { r, root: actor("agent:s"), person: actor("person"), member: (name: string) => actor(`member:${name}`) }
}
const enlisted = async (root: ReturnType<typeof session>["root"], ...names: string[]) => {
  for (const name of names) expect(await root.call("/members", "enlist", { ...SEAT, name })).toMatchObject({ outcome: "written" })
}

it("root enlists a member at /members; the roster says how each stands, its desk says who it is, and / only how many", async () => {
  const { root, person } = session(memory(), { session: "ivar-flintlock" })

  expect(root.sees("/")).toMatchObject({ members: "none yet: root enlists them at /members" })
  expect(root.sees("/members")).toMatchObject({ session: "ivar-flintlock", members: [{ name: "root", state: "working" }], needs: [] })
  expect(await person.call("/members", "enlist", SEAT)).toMatchObject({ outcome: "refused", reason: "root enlists members" })
  expect(await root.call("/members", "enlist", { ...SEAT, name: "root" })).toMatchObject({ outcome: "refused" })
  expect(await root.call("/members", "enlist", { ...SEAT, name: "Stall Hunter" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("lowercase words") })
  expect(await root.call("/members", "enlist", { ...SEAT, framing: " " })).toMatchObject({ outcome: "refused" })
  expect(await root.call("/members", "enlist", SEAT)).toMatchObject({ outcome: "written" })

  expect(root.sees("/")).toMatchObject({ members: "1 besides root: read /members" })
  expect(root.sees("/members")!.members).toEqual([
    expect.objectContaining({ name: "root" }),
    { at: "/members/stall-hunter", name: "stall-hunter", model: "opus-5.5", state: "working", on: "", note: "", since: expect.any(Number), unread: 0 },
  ])
  expect(root.sees("/members/stall-hunter")).toMatchObject({
    framing: SEAT.framing,
    task: SEAT.task,
    model: "opus-5.5",
    state: "working",
    others: [{ name: "root", framing: "the whole, and the person's intent", state: "working" }],
    inbox: [],
    latest: 0,
  })
  expect(root.offered("/members").map((h) => h.name)).toEqual(["enlist", "retire", "wake", "say", "raise"])
  expect(root.offered("/")).not.toContainEqual(expect.objectContaining({ name: "enlist" }))
})

it("mail waits at the desk it is to; the person says nothing to members; a desk's latest moves only with mail to it", async () => {
  const { root, person, member } = session()

  await enlisted(root, "a", "b")
  expect(await person.call("/members", "say", { to: "a", text: "Mind the cycle." })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("talks only with root") })
  expect(await root.call("/members", "say", { to: "person", text: "Started." })).toMatchObject({ outcome: "refused" })
  expect(await root.call("/members", "say", { to: "nobody", text: "hi" })).toMatchObject({ outcome: "refused" })
  expect(await member("stranger").call("/members/a", "say", { to: "a", text: "hi" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("/members") })
  expect(await root.call("/members", "say", { to: "a", text: "Mind the cycle." })).toMatchObject({ outcome: "written" })
  expect(await member("a").call("/members/a", "say", { to: "b", text: "Mine are on review 3." })).toMatchObject({ outcome: "written" })

  expect(member("a").sees("/members/a")).toMatchObject({ unread: 1, latest: 1, inbox: [{ n: 1, from: "root", text: "Mind the cycle." }] })
  expect(member("b").sees("/members/b")).toMatchObject({ unread: 1, latest: 2, inbox: [{ n: 2, from: "a" }] })
  expect(root.sees("/members")).toMatchObject({ needs: [] })
})

it("a member rests itself at its desk with no name to give, and mail that came since refuses the rest", async () => {
  const { root, member } = session()

  await enlisted(root, "a", "b")
  await root.call("/members", "say", { to: "a", text: "Also read line 20." })

  expect(member("a").offered("/members/a").find((h) => h.name === "rest")).toMatchObject({ args: {}, open: { state: { type: "string", choices: ["done", "waiting", "stopped"] }, on: "string", note: "string", heard: "number" } })
  expect(await member("a").call("/members/a", "rest", { ...resting, note: "seven findings" })).toMatchObject({
    outcome: "refused",
    reason: "mail came that you have not read: [1] from root. Read your desk, /members/a, act on it, then rest with heard=1",
  })
  expect(await member("a").call("/members/a", "rest", { ...resting, state: "stopped", heard: 1 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("stopped is what root says") })
  expect(await member("a").call("/members/b", "rest", { ...resting, heard: 1 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("at its own desk, /members/a") })
  expect(await member("a").call("/members/a", "rest", { ...resting, note: "seven findings", heard: 1 })).toMatchObject({ outcome: "written" })
  expect(root.sees("/members/a")).toMatchObject({ state: "done", note: "seven findings", unread: 0 })
})

it("root reads mail to it at /members and at its own desk; a heard above the desk's latest, a name too long and retiring root are refused", async () => {
  const { root, member } = session()
  const a = member("a")

  await enlisted(root, "a")
  expect(await a.call("/members/a", "say", { to: "root", text: "Found it." })).toMatchObject({ outcome: "written" })
  expect(root.sees("/members")).toMatchObject({ mail: [{ n: 1, from: "a", text: "Found it." }] })
  expect(root.sees("/members/root")).toEqual({
    ...(root.sees("/members")!.members as { name: string }[])[0],
    framing: "the whole, and the person's intent",
    task: expect.stringContaining("Decides the framings"),
    how: expect.stringContaining("are at /members"),
  })
  expect(a.sees("/members/a")).toMatchObject({ said: 1, latest: 0 })

  expect(await a.call("/members/a", "rest", { ...resting, heard: 99 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("says latest 0") })
  expect(await root.call("/members", "retire", { name: "root" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("root is not retired") })
  expect(await root.call("/members", "enlist", { ...SEAT, name: "a".repeat(41) })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("at most 40") })
})

it("a member's sheet reads the mail to it and by it at /members/NAME/mail, mail between others left out, and offers nothing", async () => {
  const { root, person, member } = session()

  await enlisted(root, "a", "b", "c")
  await root.call("/members", "say", { to: "a", text: "Read line 20." })
  await member("b").call("/members/b", "say", { to: "c", text: "Not for a." })
  await member("a").call("/members/a", "say", { to: "root", text: "Found it." })
  await member("c").call("/members/c", "say", { to: "all", text: "Done here." })

  expect(person.sees("/members/a/mail")).toEqual({
    messages: [
      { n: 1, from: "root", to: "a", text: "Read line 20.", t: expect.any(Number) },
      { n: 3, from: "a", to: "root", text: "Found it.", t: expect.any(Number) },
      { n: 4, from: "c", to: "all", text: "Done here.", t: expect.any(Number) },
    ],
  })
  expect((person.sees("/members/root/mail")!.messages as { n: number }[]).map((message) => message.n)).toEqual([1, 3, 4])
  expect(person.sees("/members/nobody/mail")).toBeUndefined()
  expect(person.offered("/members/a/mail")).toEqual([])
})

it("a rest that nothing could end is refused: no waiting on one who does not work, on the person, or in a cycle", async () => {
  const { root, member } = session()
  const waiting = { ...resting, state: "waiting", note: "needs the findings" }

  await enlisted(root, "a", "b", "c")
  await member("b").call("/members/b", "rest", { ...resting, note: "done" })

  expect(await member("a").call("/members/a", "rest", waiting)).toMatchObject({ reason: expect.stringContaining("names whom it waits on") })
  expect(await member("a").call("/members/a", "rest", { ...waiting, on: "nobody" })).toMatchObject({ reason: expect.stringContaining("no member is named nobody") })
  expect(await member("a").call("/members/a", "rest", { ...waiting, on: "person" })).toMatchObject({ reason: expect.stringContaining("wait on root") })
  expect(await member("a").call("/members/a", "rest", { ...waiting, on: "b" })).toMatchObject({ reason: expect.stringContaining("b is done and writes nothing more unless woken") })
  expect(await member("a").call("/members/a", "rest", { ...waiting, on: "c" })).toMatchObject({ outcome: "written" })
  expect(await member("c").call("/members/c", "rest", { ...waiting, on: "a" })).toMatchObject({ reason: expect.stringContaining("a waits on you") })
  expect(await member("b").call("/members/b", "rest", { ...waiting, on: "a" })).toMatchObject({ reason: expect.stringContaining("a itself waits on c") })
  expect(await member("c").call("/members/c", "rest", { ...waiting, on: "root" })).toMatchObject({ outcome: "written" })
})

it("who needs root is read from how things stand: one stopped, one waiting on it, one with mail unread; until woken, rested or retired", async () => {
  const { root, person, member } = session()

  await enlisted(root, "a", "b", "c")
  await member("b").call("/members/b", "rest", { ...resting, state: "waiting", on: "a", note: "needs a's findings" })
  await member("c").call("/members/c", "rest", { ...resting, note: "seven findings" })
  expect(root.sees("/members")).toMatchObject({ needs: [] })

  expect(await root.call("/members/a", "rest", { ...resting, state: "stopped" })).toMatchObject({ outcome: "written" })
  await root.call("/members", "say", { to: "all", text: "One more thing." })
  expect(root.sees("/members")).toMatchObject({
    needs: [
      { name: "a", why: "stopped without saying how it stands: resume it, or rest it as done" },
      { name: "b", why: "has 1 message it has not read" },
      { name: "c", why: "has 1 message it has not read" },
    ],
  })

  expect(await person.call("/members", "wake", { name: "b", why: "a stopped" })).toMatchObject({ outcome: "refused" })
  expect(await root.call("/members", "wake", { name: "b", why: "a stopped; its findings are on review 3" })).toMatchObject({ outcome: "written" })
  expect(member("b").sees("/members/b")).toMatchObject({ state: "working", inbox: [{ from: "root", text: "One more thing." }, { from: "root", text: "a stopped; its findings are on review 3" }] })
  expect(await root.call("/members/c", "rest", { ...resting, note: "nothing more is wanted" })).toMatchObject({ outcome: "written" })
  expect(root.sees("/members/c")).toMatchObject({ note: "seven findings", unread: 0 })
  expect(await member("b").call("/members", "retire", { name: "a" })).toMatchObject({ outcome: "refused" })
  expect(await root.call("/members", "retire", { name: "a" })).toMatchObject({ outcome: "written" })
  expect(root.sees("/members")).toMatchObject({ needs: [] })
  expect(root.sees("/members/a")).toBeUndefined()
})

const temp = () => mkdtempSync(join(tmpdir(), "members-"))

/** A tab's surface with one action, to tell a tab's write from the members'. */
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


it("keeps the members and their mail in members.json beside shell.json, which a tab write leaves alone; a session kept before loads with root alone", async () => {
  const dir = temp()
  const first = run(shell({ counter }), shellKeep(dir))

  await first.call("/", "open", { surface: "counter" }, "agent:s")
  expect(readdirSync(dir).sort()).toEqual([SHELL_FILE, "tabs"])
  await first.call("/members", "enlist", { ...SEAT, name: "a" }, "agent:s")
  await first.call("/members", "say", { to: "a", text: "Go." }, "agent:s")

  const kept = JSON.parse(await Bun.file(join(dir, MEMBERS_FILE)).text())
  const was = statSync(join(dir, MEMBERS_FILE)).mtimeMs

  expect(kept).toMatchObject({ members: [{ name: "root" }, { name: "a", framing: SEAT.framing }], messages: [{ n: 1, to: "a", text: "Go." }] })
  expect(JSON.parse(await Bun.file(join(dir, SHELL_FILE)).text())).not.toHaveProperty("members")
  await Bun.sleep(20)
  await first.call("/counter", "bump", {}, "agent:s")
  expect(statSync(join(dir, MEMBERS_FILE)).mtimeMs).toBe(was)
  await first.stop()

  const again = run(shell({ counter }), shellKeep(dir))

  expect(again.read("/members/a", "member:a")).toMatchObject({ framing: SEAT.framing, inbox: [{ text: "Go." }] })
  await again.stop()

  const before = temp()

  writeFileSync(join(before, SHELL_FILE), JSON.stringify({ tabs: [], next: 4 }))

  const old = run(shell({}), shellKeep(before))

  expect(old.read("/members", "agent:s")).toMatchObject({ members: [{ name: "root", state: "working" }], needs: [] })
  expect(readdirSync(before)).toEqual([SHELL_FILE])
  await old.stop()
  for (const each of [dir, before]) rmSync(each, { recursive: true, force: true })
})

const closes: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const close of closes.splice(0)) await close()
})

it("a member waiting after it read its desk is woken by mail to it, told who changed it, and not by mail to another", async () => {
  const dir = temp()
  const root = defineRoot({ name: "roster", ui: dir, surface: shell({ counter }) })

  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "1" }))

  const runtime = await startRuntime(root, ["--session", "S"], { entry: join(dir, "scripts/open.ts"), env: { BABAVOSS_HOME: dir }, watch: [], log: () => {}, exit: () => {} })

  if (!runtime) throw new Error("not started")
  closes.push(async () => {
    await runtime.close()
    rmSync(dir, { recursive: true, force: true })
  })

  const endpoint = readJsonFile<Endpoint>(endpointFile(join(dir, "sessions", "S", "roster")))!
  const request = async (path: string, actor: string, call?: unknown) =>
    (
      await fetch(`http://127.0.0.1:${runtime.port}${path}`, {
        method: call ? "POST" : "GET",
        headers: { accept: "text/plain", [SERVICE_HEADER]: endpoint.token, [ACTOR_HEADER]: actor },
        ...(call ? { body: JSON.stringify(call) } : {}),
      })
    ).text()
  const enlist = (name: string) => request("/members", "agent:S", { handle: "enlist", args: { ...SEAT, name } })

  await enlist("a")
  await enlist("b")
  expect(await request("/members/a", "member:a")).toContain(`framing: "${SEAT.framing}"`)

  await request("/members", "agent:S", { handle: "say", args: { to: "b", text: "For b alone." } })
  expect(await request("/_/wait?seconds=0", "member:a")).toBe("nothing changed")

  const waiting = request("/_/wait?seconds=2", "member:a")

  await request("/members", "agent:S", { handle: "say", args: { to: "a", text: "For a." } })
  expect(await waiting).toBe("/members/a changed by root: read it")

  // Not read yet: a second mail by the same one is named again, and mail to another still is not.
  expect(await request("/_/wait?seconds=0", "member:a")).toBe("nothing changed")
  await request("/members", "agent:S", { handle: "say", args: { to: "a", text: "And again." } })
  expect(await request("/_/wait?seconds=0", "member:a")).toBe("/members/a changed by root: read it")
  await request("/members", "agent:S", { handle: "say", args: { to: "b", text: "For b once more." } })
  expect(await request("/_/wait?seconds=0", "member:a")).toBe("nothing changed")

  const desk = await request("/members/a", "member:a")

  expect(desk).toContain("changed by root:")
  expect(desk).toContain("For a.")

  // Mail to root shows where root reads, and ends root's wait.
  await request("/members", "agent:S")
  await request("/members/a", "member:a", { handle: "say", args: { to: "root", text: "Seven are pinned." } })
  expect(await request("/_/wait?seconds=0", "agent:S")).toBe("/members changed by a: read it")

  const roster = await request("/members", "agent:S")

  expect(roster).toContain("changed by a:")
  expect(roster).toContain("Seven are pinned.")

  // Two changed it: each line shows once.
  await request("/members/b", "member:b")
  await request("/members/a", "member:a", { handle: "rest", args: { state: "done", on: "", note: "", heard: "3" } })
  await request("/members", "agent:S", { handle: "wake", args: { name: "b", why: "Take it from a." } })

  const both = await request("/members/b", "member:b")

  expect(both).toStartWith("changed by a and root:")
  expect(both.split("+ inbox").length).toBe(2)
  expect(both.split("latest: ").length).toBe(3)

  // A tab opened and closed drops the tab's routes and keeps a desk's: mail after it still ends the wait.
  await request("/", "agent:S", { handle: "open", args: { surface: "counter" } })
  await request("/", "agent:S", { handle: "close", args: { n: "1" } })
  await request("/members", "agent:S", { handle: "say", args: { to: "b", text: "After the tab." } })
  expect(await request("/_/wait?seconds=0", "member:b")).toBe("/members/b changed by root: read it")
})
