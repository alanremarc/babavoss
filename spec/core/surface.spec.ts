// A surface run in this process, as a spec or a tool runs one; a session's runs the same way inside its runtime, and the doors reach it only there.
import { setTimeout as sleep } from "node:timers/promises"
import { describe, expect, it } from "bun:test"
import {
  action,
  admit,
  handle,
  handles,
  isOptional,
  meant,
  object,
  route,
  run,
  surface,
  view,
  type Ports,
  type Running,
  type Saved,
  type Update,
} from "../../framework/core/surface/index.ts"

type Note = { id: number; title: string; published: boolean; draft: string }
type Model = { notes: Note[]; actor?: string; error?: string; busy?: boolean }
type Command = { kind: "save"; id: number } | { kind: "explode" }
type Event = { kind: "saved"; id: number } | { kind: "failed"; error: string }

const revise = action({
  name: "revise",
  description: ({ id }) => `Revise note ${id}`,
  subject: { id: "number" },
  inputs: { title: "string", published: "boolean" },
  update(model: Model, { id, title, published }, call): Update<Model, Command> {
    if (!title.trim()) return { refused: "A note needs a title" }

    return {
      model: { ...model, notes: model.notes.map((n) => (n.id === id ? { ...n, title, published } : n)), actor: call.actor },
      commands: [{ kind: "save", id }],
    }
  },
})
const explode = action({
  name: "explode",
  description: "a command that throws",
  subject: {},
  inputs: {},
  update: (m: Model): Update<Model, Command> => ({ model: { ...m, busy: true }, commands: [{ kind: "explode" }] }),
})
const summary = object(
  (n: Note) => ({ id: n.id }),
  (n) => ({ title: n.title })
)
const pages = view([revise, explode], {
  "/": (m) => ({
    notes: m.notes.map((n) => ({ ...summary.view(n), ...(!n.published && { revise: revise.bind(summary.ref(n)) }) })),
    ...(!m.busy && { explode: explode.bind({}) }),
    error: m.error,
  }),
  "/notes/:id": (m, { id }) => {
    const n = m.notes.find((x) => x.id === Number(id))

    return n && summary.view(n)
  },
})
const notes = surface<Model, Event, Command>({
  description: "Notes",
  init: () => ({ notes: [{ id: 1, title: "One", published: false, draft: "secret" }] }),
  update: (m, msg) =>
    msg.kind === "call" ? pages.update(m, msg) : msg.kind === "saved" ? { model: { ...m, busy: false } } : { model: { ...m, busy: false, error: msg.error } },
  view: pages.view,
  async run(c, send) {
    if (c.kind === "explode") throw new Error("boom")
    await sleep(5)
    send({ kind: "saved", id: c.id })
  },
  failed: (_c, error) => ({ kind: "failed", error }),
})
const memory = <M>(): Pick<Ports<M>, "load" | "save"> => {
  let kept: Saved | undefined

  return { load: () => kept, save: (saved) => void (kept = saved) }
}
const settled = (r: Running<Model>) =>
  new Promise<void>((done) => {
    const off = r.subscribe(() => {
      if (!r.busy()) {
        off()
        done()
      }
    })
  })

describe("the view", () => {
  it("finds handles where they stand and admits calls against them", () => {
    const v = { notes: [{ id: 1, remove: handle("remove", "remove 1", { id: 1 }) }], add: handle("add", "add", {}, { text: "string" }) }

    expect(handles(v).map((h) => h.name)).toEqual(["remove", "add"])
    expect(admit(v, "/", "remove", { id: 1 })).toMatchObject({ name: "remove" })
    expect(admit(v, "/", "remove", { id: 2 })).toBe('remove {"id":2} is not offered at /; offered: remove {"id":1}, add')
    expect(admit({ at: "/x", broken: "x is broken" }, "/x", "add", {})).toBe("add {} is not offered at /x; offered: nothing; x is broken")
    expect(admit(v, "/", "add", { text: 5 })).toBe("add: text must be a string")
    expect(admit(v, "/", "add", { text: "x", more: 1 })).toBe("add takes no more")
    expect(admit(v, "/", "add", [] as never)).toBe("args must be a JSON object")
  })

  it("allows optional inputs to be omitted, validates them when supplied, and marks them with ? in meant()", () => {
    const patch = action({
      name: "patch",
      description: "update fields",
      subject: {},
      inputs: {
        id: "string",
        title: { type: "string", kind: "line", optional: true },
        side: { type: "string", choices: ["left", "right"] as const, optional: true },
        zoom: { type: "number", range: [1, 5] as const, optional: true },
      },
      update: (_m: { last?: string }, args) => ({ model: { last: `${args.id}:${args.title ?? ""}:${args.side ?? ""}:${args.zoom ?? ""}` } }),
    })
    const v = { patch: patch.bind({}) }

    expect(isOptional("string")).toBe(false)
    expect(isOptional({ type: "string", optional: true })).toBe(true)
    expect(meant({ type: "string", optional: true })).toBe("string?")
    expect(meant({ type: "string", kind: "line", optional: true })).toBe("line?")
    expect(meant({ type: "string", kind: "id", optional: true })).toBe("id(string)?")
    expect(meant({ type: "string", choices: ["left", "right"], optional: true })).toBe("left|right?")
    expect(meant({ type: "number", range: [1, 5], optional: true })).toBe("1..5?")

    expect(admit(v, "/", "patch", { id: "a" })).toMatchObject({ name: "patch" })
    expect(admit(v, "/", "patch", { id: "a", title: "hi", side: "left", zoom: 3 })).toMatchObject({ name: "patch" })
    expect(admit(v, "/", "patch", {})).toBe("patch: id must be a string")
    expect(admit(v, "/", "patch", { id: "a", title: 42 })).toBe("patch: title must be a string")
    expect(admit(v, "/", "patch", { id: "a", side: "top" })).toBe('patch: side must be one of left, right, not "top"')
    expect(admit(v, "/", "patch", { id: "a", zoom: 9 })).toBe("patch: zoom must be a whole number from 1 to 5, not 9")
  })

  it("matches routes segment by segment", () => {
    const routes = { "/": () => ({}), "/notes/:id": (_m: unknown, p: Record<string, string>) => ({ id: p.id }) }

    expect(route(routes, "/notes/7/")?.params).toEqual({ id: "7" })
    expect(route(routes, "/notes")).toBeUndefined()

    // A last `*name` takes all that is left, one segment or more, and an earlier pattern still wins where it matches.
    const deep = { "/": () => ({}), "/open/pinned": () => ({}), "/open/*path": (_m: unknown, p: Record<string, string>) => ({ path: p.path }) }

    expect(route(deep, "/open/src/a b/c.ts")?.params).toEqual({ path: "src/a b/c.ts" })
    expect(route(deep, "/open/README.md")?.params).toEqual({ path: "README.md" })
    expect(route(deep, "/open/pinned")?.params).toEqual({})
    expect(route(deep, "/open")).toBeUndefined()
    expect(() => view([revise, revise], { "/": () => ({}) })).toThrow("unique")
    expect(() => view([], { "/": () => ({}), notes: () => ({}) })).toThrow("A route is a path")
  })
})

describe("a running surface", () => {
  it("writes an admitted call, refuses the rest, keeps private state private, and lands command events through the queue", async () => {
    const r = run(notes, memory<Model>())

    try {
      expect(r.cause()).toBeUndefined()
      expect(JSON.stringify(r.read("/"))).not.toContain("secret")
      expect(r.read("/notes/1")).toEqual({ id: 1, title: "One" })
      expect(await r.call("/", "revise", { id: 1, title: " ", published: false }, "agent")).toEqual({ outcome: "refused", reason: "A note needs a title" })
      expect(await r.call("/", "revise", { id: 9, title: "x", published: false }, "agent")).toMatchObject({ outcome: "refused" })

      const written = await r.call("/", "revise", { id: 1, title: "Uno", published: true }, "agent")

      expect(written).toMatchObject({ outcome: "written", view: { notes: [{ id: 1, title: "Uno" }] } })
      expect([r.busy(), r.jobs()]).toEqual([1, ["agent"]])
      // Each commit names its cause: the call, then the event its command reported, with the actor that started it.
      expect(r.cause()).toEqual({ actor: "agent", call: true, path: "/" })
      await settled(r)
      expect(r.model()).toMatchObject({ actor: "agent", busy: false })
      expect(r.cause()).toEqual({ actor: "agent", call: false })
      expect(await r.call("/", "revise", { id: 1, title: "x", published: false }, "agent")).toMatchObject({ reason: expect.stringContaining("not offered") })
    } finally {
      await r.stop()
    }
  })

  it("turns a command that throws into the failed event, and restores the kept model", async () => {
    const ports = memory<Model>()
    const r = run(notes, ports)

    await r.call("/", "explode", {}, "agent")
    await settled(r)
    expect(r.model()).toMatchObject({ error: "boom", busy: false })
    await r.stop()
    expect(run(notes, ports).model()).toMatchObject({ error: "boom" })
  })

  it("fails once when persistence breaks, and refuses from then on", async () => {
    const lines: string[] = []
    const r = run(notes, { load: () => undefined, save: () => {}, log: (l) => lines.push(l) })
    let saves = 0

    r.subscribe(() => saves++)

    const broken = run(notes, {
      load: () => undefined,
      save: () => {
        if (saves++ > 0) throw new Error("disk full")
      },
    })

    expect(await broken.call("/", "revise", { id: 1, title: "x", published: false }, "agent")).toEqual({ outcome: "refused", reason: "disk full" })
    expect(broken.failure()).toBe("disk full")
    expect(await broken.call("/", "revise", { id: 1, title: "y", published: false }, "agent")).toEqual({ outcome: "refused", reason: "disk full" })
    await Promise.all([r.stop(), broken.stop()])
  })

  it("hears each notice a commit gives with its cause, before its subscribers are told, and drops one that is not a line of text", async () => {
    const lines: string[] = []
    const said = surface<{ n: number }, { kind: "late" }, { kind: "go" }>({
      description: "says",
      init: () => ({ n: 0 }),
      update: (m, msg) =>
        msg.kind === "late"
          ? { model: m, notices: [{ text: "late", at: "/x", from: "other" }] }
          : msg.handle === "no"
            ? { refused: "no" }
            : { model: { n: m.n + 1 }, notices: [" one ", "", { text: 3 } as unknown as string], commands: [{ kind: "go" }] },
      view: () => ({ say: handle("say", "say"), no: handle("no", "no") }),
      run: async (_c, send) => send({ kind: "late" }),
      failed: () => ({ kind: "late" }),
    })
    const r = run(said, { ...memory(), log: (l) => lines.push(l) })
    const heard: unknown[] = []
    let told = 0

    r.notices((n) => heard.push({ ...n, told }))
    r.subscribe(() => told++)
    await r.call("/", "no", {}, "person")
    await r.call("/", "say", {}, "person")
    await r.settled()
    await sleep(5)
    expect(heard).toEqual([
      { text: "one", cause: { actor: "person", call: true, path: "/" }, told: 0 },
      { text: "late", at: "/x", from: "other", cause: { actor: "person", call: false }, told: expect.any(Number) },
    ])
    expect(lines.filter((l) => l.startsWith("a notice"))).toHaveLength(2)
    await r.stop()
  })
})
