// The shell's baba: discovered babas listed at / and opened as tabs, tab facts/actions carried to /,
// path prefixing, per-tab error isolation, `show` pointing, row action patterns, and the root's own places.
import { setTimeout as sleep } from "node:timers/promises"
import { describe, expect, it } from "bun:test"
import { action, run, story, baba, view, type Ports, type Saved, type Update } from "../../../core/index.ts"
import { addressed, arranged, EMPTY, patterned, shell, whole } from "../../../host/shell/src/shell.ts"
import { placeOf, ROOT } from "../../../host/shell/ui/shell/pointing.ts"
import { PLACES } from "../../../host/runtime/places.ts"
import { RESERVED } from "../../../host/runtime/provision.ts"
import rootSkill from "../../../skill/baba/src/baba.ts"
import { own } from "../../../ui/tab.tsx"

type Model = { title: string; n: number; busy?: boolean }
type Event = { kind: "bumped" } | { kind: "failed"; error: string }
type Command = { kind: "later" }

const bump = action({
  name: "bump",
  description: "add",
  subject: {},
  inputs: { by: "number" },
  update: (m: Model, { by }): Update<Model, Command> => ({ model: { ...m, n: m.n + by } }),
})
const later = action({
  name: "later",
  description: "bump soon",
  subject: {},
  inputs: {},
  update: (m: Model): Update<Model, Command> => ({ model: { ...m, busy: true }, commands: [{ kind: "later" }] }),
})
const pages = view([bump, later], {
  "/": (m) => ({ title: m.title, n: m.n, detail: { at: "/n" }, bump: bump.bind({}), ...(!m.busy && { later: later.bind({}) }) }),
  "/n": (m) => ({ at: "/n", n: m.n }),
})
const counter = baba<Model, Event, Command>({
  description: "counts things",
  init: () => ({ title: "Counter", n: 0 }),
  start: () => [{ kind: "later" }],
  update: (m, msg) => (msg.kind === "call" ? pages.update(m, msg) : msg.kind === "bumped" ? { model: { ...m, n: m.n + 1, busy: false } } : { model: m }),
  view: pages.view,
  async run(_c, send) {
    await sleep(5)
    send({ kind: "bumped" })
  },
  failed: (_c, error) => ({ kind: "failed", error }),
})
const fragile: typeof counter = {
  ...counter,
  start: (m: Model) => {
    if (m.n < 0) throw new Error("negative")

    return [{ kind: "later" }]
  },
  working: (m: Model) => {
    if (m.n < 0) throw new Error("negative")

    return true
  },
  update: (m: Model, msg) => {
    if (m.n < 0) throw new Error("negative")

    return counter.update(m, msg)
  },
  view: (m: Model, path) => {
    if (m.n < 0) throw new Error("negative")

    return pages.view(m, path)
  },
}
const negative = { tabs: [{ n: 1, surface: "counter", model: { title: "Counter", n: -1 } }], next: 2 }
const memory = <M>(): Pick<Ports<M>, "load" | "save"> => {
  let kept: Saved | undefined

  return { load: () => kept, save: (saved) => void (kept = saved) }
}
const settled = (r: { subscribe(fn: () => void): () => void; busy(): number }) =>
  new Promise<void>((done) => {
    const off = r.subscribe(() => {
      if (!r.busy()) {
        off()
        done()
      }
    })
  })

describe("the shell baba", () => {
  it("lists its babas with open, opens them as tabs, routes calls and events into the tab, and closes", async () => {
    const r = run(shell({ counter }), memory())

    try {
      expect(r.read("/")).toEqual({
        title: "baba",
        babas: [{ name: "counter", description: "counts things", open: expect.objectContaining({ name: "open", args: { name: "counter" } }) }],
        tabs: [],
      })
      expect(await r.call("/", "open", { name: "nope" }, "agent")).toMatchObject({ outcome: "refused" })

      const opened = await r.call("/", "open", { name: "counter" }, "agent")

      expect(opened).toMatchObject({ outcome: "written", view: { tabs: [{ at: "/counter", n: 1, surface: "counter", title: "Counter" }] } })
      await settled(r)
      expect(r.read("/counter")).toMatchObject({ n: 1 })
      expect(r.read("/counter/n")).toMatchObject({ n: 1 })
      expect(r.read("/tabs/1")).toBeUndefined()
      expect(await r.call("/counter", "bump", { by: 2 }, "agent")).toMatchObject({ outcome: "written", view: { n: 3 } })
      expect(await r.call("/counter", "later", {}, "agent")).toMatchObject({ outcome: "written" })
      expect(r.jobs()).toEqual(["agent"])
      await settled(r)
      expect(r.read("/counter/n")).toMatchObject({ n: 4 })
      expect(await r.call("/", "close", { n: 1 }, "agent")).toMatchObject({ outcome: "written", view: { tabs: [] } })
      expect(r.read("/counter")).toBeUndefined()
      expect(await r.call("/counter", "bump", { by: 1 }, "agent")).toEqual({
        outcome: "refused",
        reason: "/counter was closed by the agent: open it with open name=counter at /",
      })
    } finally {
      await r.stop()
    }
  })

  it("is an empty desktop with no babas and carries the project title", () => {
    expect(story(shell({})).agent.sees("/")).toEqual({ title: "baba", empty: EMPTY, babas: [], tabs: [] })
    expect(EMPTY).toContain("baba new NAME")

    const titled = story(shell({}, { title: "Billing desk" }))

    expect([titled.agent.sees("/")!.title, titled.person.sees("/")!.title]).toEqual(["Billing desk", "Billing desk"])
  })

  it("restores its tabs with their babas' models and starts their commands again", async () => {
    const ports = memory<unknown>()
    const first = run(shell({ counter }), ports)

    await first.call("/", "open", { name: "counter" }, "agent")
    await settled(first)
    await first.call("/counter", "bump", { by: 5 }, "agent")
    await first.stop()

    const second = run(shell({ counter }), ports)

    expect(second.busy()).toBe(1)
    await settled(second)
    expect(second.read("/counter/n")).toMatchObject({ n: 7 })
    await second.stop()
  })

  it("tells the agent at / what changes in a tab: each tab carries its baba's facts and actions", async () => {
    const { agent, person, world } = story(shell({ counter }))

    await agent.call("/", "open", { name: "counter" })
    await world.settle({ kind: "tab", n: 1, event: { kind: "bumped" } })
    expect(agent.sees("/")!.tabs).toMatchObject([{ at: "/counter", surface: "counter", title: "Counter", facts: { n: 1, detail: { at: "/counter/n" } } }])
    expect(JSON.stringify((agent.sees("/")!.tabs as { facts: unknown }[])[0]!.facts)).not.toContain("bump")
    expect(agent.sees("/")!.tabs).toMatchObject([{ actions: [{ at: "/counter", offers: [{ name: "bump" }, { name: "later" }] }] }])
    agent.told()
    await person.call("/counter", "bump", { by: 2 })
    expect(agent.told()).toEqual(['/counter "Counter" (tab 1)', "n: 1 → 3"])
  })

  it("gives the paths a baba names under at whole, and a tab's page its own back", async () => {
    const { agent } = story(shell({ counter }))

    await agent.call("/", "open", { name: "counter" })
    expect(agent.sees("/counter")).toMatchObject({ detail: { at: "/counter/n" } })
    expect(agent.sees(String((agent.sees("/counter")!.detail as { at: string }).at))).toMatchObject({ n: 0 })
    expect(whole({ at: "/", list: [{ at: "/a/b", when: { at: 5 } }], file: "/etc" }, "/queue")).toEqual({
      at: "/queue",
      list: [{ at: "/queue/a/b", when: { at: 5 } }],
      file: "/etc",
    })
    expect(own({ at: "/queue", list: [{ at: "/queue/a/b" }, { at: "/queues/c" }] }, "/queue")).toEqual({
      at: "/",
      list: [{ at: "/a/b" }, { at: "/queues/c" }],
    })
  })

  it("keeps a tab whose baba fails on what it keeps to that tab: / lists it as broken, with why, and it can be closed", async () => {
    const issues = view([], { "/": (m: { issues: string[] }) => ({ title: "Queue", open: m.issues.filter(Boolean).length }) })
    const queue = (restore?: (saved: unknown) => { issues: string[] }) =>
      baba<{ issues: string[] }, { kind: "none" }, never>({
        description: "keeps issues",
        init: () => ({ issues: [] }),
        ...(restore && { restore }),
        update: (m) => ({ model: m }),
        view: issues.view,
        run: async () => {},
        failed: () => ({ kind: "none" }),
      })
    const ports = memory<unknown>()
    const first = run(shell({ counter }), ports)

    await first.call("/", "open", { name: "counter" }, "agent")
    await settled(first)
    await first.stop()

    const second = run(shell({ counter: queue(), queue: queue() }), ports)

    try {
      await second.call("/", "open", { name: "queue" }, "agent")

      const home = second.read("/", "agent")!

      expect(home.tabs).toMatchObject([
        {
          at: "/counter",
          surface: "counter",
          broken: expect.stringContaining("tab 1 is broken: its counter baba fails on the state the tab keeps"),
          close: { name: "close", args: { n: 1 } },
        },
        { at: "/queue", surface: "queue", title: "Queue", facts: { open: 0 } },
      ])
      expect(second.read("/counter")).toMatchObject({ broken: expect.stringContaining("tab 1 is broken") })
      expect(await second.call("/", "open", { name: "queue" }, "agent")).toMatchObject({ outcome: "written" })
      expect(second.failure()).toBeUndefined()
      expect(await second.call("/", "close", { n: 1 }, "agent")).toMatchObject({ outcome: "written", view: { tabs: [{ surface: "queue" }] } })
      expect(second.read("/queue")).toMatchObject({ open: 0 })
    } finally {
      await second.stop()
    }

    const unrestorable = queue(() => {
      throw new Error("saved issues are not a list")
    })
    const third = run(shell({ queue: unrestorable }), ports)

    try {
      expect(third.failure()).toBeUndefined()
      expect(third.read("/")!.tabs).toMatchObject([
        {
          at: "/queue",
          broken: expect.stringContaining("tab 2 is broken: its queue baba cannot restore the state the tab keeps (saved issues are not a list)"),
          close: { name: "close" },
        },
      ])
    } finally {
      await third.stop()
    }
  })

  it("refuses a call into a broken tab with why, and lets its events land nowhere", () => {
    const program = shell({ counter: fragile })
    const model = { tabs: [{ n: 1, surface: "counter", model: { title: "Counter", n: -1 } }], next: 2 }

    expect(program.update(model, { kind: "call", path: "/counter", handle: "bump", args: { by: 1 }, actor: "agent" })).toEqual({
      refused: expect.stringContaining("tab 1 is broken: its counter baba fails on the state the tab keeps (negative)"),
    })
    expect(program.update(model, { kind: "tab", n: 1, event: { kind: "bumped" } })).toEqual({ model })
    expect(program.working?.(model)).toBe(false)
    expect(program.start?.(model)).toEqual([])
  })

  it("says why a call into a broken tab is refused, in the refusal itself", async () => {
    const { agent } = story(shell({ counter: fragile }), { model: negative })

    expect(await agent.call("/counter", "bump", { by: 1 })).toMatchObject({
      outcome: "refused",
      reason: expect.stringContaining("tab 1 is broken: its counter baba fails on the state the tab keeps (negative)"),
    })
  })

  it("puts a tab's fault on the baba's code when it fails on a fresh state too", () => {
    const unwritten: typeof counter = {
      ...counter,
      view: () => {
        throw new Error("view is not written yet")
      },
    }
    const kept = { model: { tabs: [{ n: 1, surface: "counter", model: { title: "Counter", n: 3 } }], next: 2 } }
    const { agent } = story(shell({ counter: unwritten }), kept)

    expect(agent.sees("/")!.tabs).toMatchObject([
      {
        at: "/counter",
        broken: expect.stringContaining("tab 1 is broken: its counter baba fails in its own code (view is not written yet)"),
        close: { name: "close" },
      },
    ])
  })

  it("keeps a path its baba cannot show to that path while the rest of the tab works", async () => {
    const split: typeof counter = {
      ...counter,
      start: undefined,
      view: (m: Model, path) => {
        if (path === "/n") throw new Error("n is not shown yet")

        return pages.view(m, path)
      },
    }
    const { agent } = story(shell({ counter: split }))

    await agent.call("/", "open", { name: "counter" })
    expect(agent.sees("/")!.tabs).toMatchObject([{ at: "/counter", title: "Counter", facts: { n: 0 } }])
    expect(agent.sees("/")!.tabs).not.toMatchObject([{ broken: expect.anything() }])
    expect(agent.sees("/counter/n")).toMatchObject({
      broken: expect.stringContaining("/counter/n cannot be shown: its counter baba fails there (n is not shown yet)"),
    })
    expect(await agent.call("/counter/n", "bump", { by: 1 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("/counter/n cannot be shown") })
    expect(await agent.call("/counter", "bump", { by: 2 })).toMatchObject({ outcome: "written", view: { n: 2 } })
  })

  it("reads a tab's view at / once for the desktop and summarizes row actions as one pattern", async () => {
    type Rows = { rows: number[]; bad?: number }

    const read: string[] = []
    const drop = action({ name: "drop", description: "drop row N", subject: { n: "number" }, inputs: {}, update: (m: Rows, { n }): Update<Rows, never> => ({ model: { ...m, rows: m.rows.filter((r) => r !== n) } }) })
    const fail = action({ name: "fail", description: "fail at a row", subject: {}, inputs: { n: "number" }, update: (m: Rows, { n }): Update<Rows, never> => ({ model: { ...m, bad: n } }) })
    const listed = view([drop, fail], {
      "/": (m) => ({ title: "Rows", fail: fail.bind({}), rows: m.rows.map((n) => ({ at: `/rows/${n}`, n })) }),
      "/rows/:n": (m, { n }) => {
        if (Number(n) === m.bad) throw new Error("a bad row")

        return { n: Number(n), drop: drop.bind({ n: Number(n) }) }
      },
    })
    const rows = baba<Rows, { kind: "none" }, never>({
      description: "rows",
      init: () => ({ rows: Array.from({ length: 40 }, (_, i) => i + 1) }),
      update: (m, msg) => (msg.kind === "call" ? listed.update(m, msg) : { model: m }),
      view: (m, path) => {
        read.push(path)

        return listed.view(m, path)
      },
      run: async () => {},
      failed: () => ({ kind: "none" }),
    })
    const { agent } = story(shell({ rows, counter: { ...counter, start: undefined } }))

    await agent.call("/", "open", { name: "rows" })
    await agent.call("/", "open", { name: "counter" })
    read.length = 0

    const pattern = { at: "/rows/rows/N", offers: [{ name: "drop", fixed: { n: "N" }, open: {}, description: "drop row N" }] }

    expect(agent.sees("/")!.tabs).toMatchObject([{ at: "/rows", title: "Rows", actions: [{ at: "/rows", offers: [{ name: "fail" }] }, pattern] }, { at: "/counter" }])
    expect(read.filter((path) => path === "/")).toHaveLength(1)
    expect(read.filter((path) => path !== "/")).toHaveLength(40)
    await agent.call("/rows", "fail", { n: 7 })
    expect(agent.sees("/")!.tabs).toMatchObject([{ at: "/rows", title: "Rows", actions: [{ at: "/rows" }, pattern] }, { at: "/counter" }])
  })

  it("refuses to open a tab whose baba fails as it opens", async () => {
    const failing = (part: "init" | "start" | "view"): typeof counter => ({
      ...counter,
      [part]: () => {
        throw new Error(`${part} fails`)
      },
    })
    const { agent } = story(shell({ "fails-in-init": failing("init"), "fails-in-start": failing("start"), "fails-in-view": failing("view"), counter }))

    for (const part of ["init", "start", "view"]) {
      expect(await agent.call("/", "open", { name: `fails-in-${part}` })).toEqual({
        outcome: "refused",
        reason: `no fails-in-${part} tab is opened: its baba fails as it opens (${part} fails); fix the baba's code`,
      })
    }
    expect(agent.sees("/")!.tabs).toEqual([])
    expect(await agent.call("/", "open", { name: "counter" })).toMatchObject({ outcome: "written", view: { tabs: [{ at: "/counter" }] } })
  })

  it("lets the agent show a place in a tab to bring it to the front", async () => {
    const { agent, person, world } = story(shell({ counter }))

    expect(agent.offered("/")).not.toContain("show")
    await agent.call("/", "open", { name: "counter" })
    await world.settle({ kind: "tab", n: 1, event: { kind: "bumped" } })
    expect(agent.offered("/")).toContain("show")
    expect(person.offered("/")).not.toContain("show")
    await agent.call("/", "show", { at: "/counter/n/" })
    expect(person.sees("/")!.pointed).toEqual({ at: "/counter/n", n: 2 })
    await agent.call("/", "show", { at: "/counter/n" })
    expect(person.sees("/")!.pointed).toEqual({ at: "/counter/n", n: 3 })
    expect(await agent.call("/", "show", { at: "/counter/nope" })).toEqual({
      outcome: "refused",
      reason: "nothing at /counter/nope: the counter baba has no such path",
    })
    expect(await agent.call("/", "show", { at: "/queue" })).toEqual({ outcome: "refused", reason: "nothing at /queue" })
  })

  it("drops where it last pointed when it restores", () => {
    const kept = { tabs: [{ n: 1, surface: "counter", model: { title: "Counter", n: 0 } }], next: 2, pointed: { at: "/counter", n: 3 } }

    expect(shell({ counter }).restore!(kept).pointed).toBeUndefined()
  })

  it("gives a tab's notices with the tab's path whole and its baba named", async () => {
    type Said = { n: number }
    const say = action({
      name: "say",
      description: "say",
      subject: {},
      inputs: {},
      update: (m: Said): Update<Said, never> => ({ model: { n: m.n + 1 }, notices: ["said once", { text: "said there", at: "/things/1" }] }),
    })
    const speaking = view([say], { "/": (m) => ({ n: m.n, say: say.bind({}) }) })
    const sayer = baba<Said, { kind: "none" }, never>({
      description: "says",
      init: () => ({ n: 0 }),
      update: (m, msg) => (msg.kind === "call" ? speaking.update(m, msg) : { model: m }),
      view: speaking.view,
      run: async () => {},
      failed: () => ({ kind: "none" }),
    })
    const r = run(shell({ sayer }), memory())
    const heard: unknown[] = []

    r.notices(({ cause: _cause, ...n }) => heard.push(n))
    await r.call("/", "open", { name: "sayer" }, "agent")
    await r.call("/sayer", "say", {}, "person")
    expect(heard).toEqual([
      { text: "said once", at: "/sayer", from: "sayer" },
      { text: "said there", at: "/sayer/things/1", from: "sayer" },
    ])
    await r.stop()
  })

  it("refuses bad baba names", () => {
    expect(() => shell({ "Bad Name": counter })).toThrow("kebab-case")
  })
})

describe("a tab's address", () => {
  it("is its baba's name: a read, a call and a highlight at /NAME go to the tab", async () => {
    const { agent, person } = story(shell({ counter }))

    await agent.call("/", "open", { name: "counter" })
    agent.told()
    expect(agent.sees("/")!.tabs).toMatchObject([{ at: "/counter", n: 1, facts: { detail: { at: "/counter/n" } }, actions: [{ at: "/counter", offers: [{ name: "bump" }, { name: "later" }] }] }])
    expect(agent.sees("/counter")).toMatchObject({ title: "Counter", detail: { at: "/counter/n" } })
    expect(agent.sees("/counter/n")).toEqual({ at: "/counter/n", n: 0 })
    expect(await agent.call("/counter", "bump", { by: 2 })).toMatchObject({ outcome: "written", view: { n: 2 } })
    expect(await agent.call("/", "show", { at: "/counter/n" })).toMatchObject({ outcome: "written" })
    expect(person.sees("/")!.pointed).toEqual({ at: "/counter/n", n: 2 })
    agent.told()
    await person.call("/counter", "bump", { by: 1 })
    expect(agent.told()).toEqual(['/counter "Counter" (tab 1)', "n: 2 → 3"])
  })

  it("stays the baba's when closed and re-opened, and says who closed it while it is closed", async () => {
    const { agent, person } = story(shell({ counter }))

    await agent.call("/", "open", { name: "counter" })
    await agent.call("/counter", "bump", { by: 2 })
    agent.told()
    await person.call("/", "close", { n: 1 })
    expect(await agent.call("/counter", "bump", { by: 1 })).toEqual({
      outcome: "refused",
      reason: "/counter was closed by the person: open it with open name=counter at /",
    })
    await person.call("/", "open", { name: "counter" })
    expect(await agent.call("/counter", "bump", { by: 1 })).toMatchObject({ outcome: "written", view: { n: 1 } })
  })

  it("reads a tab's name and the path within it from a path", () => {
    expect(addressed("/queue/issues/42/")).toEqual({ name: "queue", path: "/issues/42" })
    expect(addressed("/")).toBeUndefined()
  })

  it("lists its babas in a fixed order: the project's, then the person's own, alphabetical within each", () => {
    const s = shell({ zeta: counter, files: counter, canvas: counter, alpha: counter }, { global: ["canvas", "alpha"], broken: { queue: "fails" } })
    const listed = story(s).agent.sees("/")!.babas as { name: string }[]

    expect(listed.map((it) => it.name)).toEqual(["files", "queue", "zeta", "alpha", "canvas"])
  })

  it("lists first the babas the person arranged, in their order, and saves it for the project", async () => {
    let stored = ["zeta", "gone"]
    const s = shell({ zeta: counter, files: counter, canvas: counter }, { global: ["canvas"], order: { saved: () => stored, save: (names) => (stored = names) } })
    const { agent, person } = story(s)
    const names = () => (agent.sees("/")!.babas as { name: string }[]).map((it) => it.name)

    expect(names()).toEqual(["zeta", "files", "canvas"])
    expect(await person.call("/", "arrange", { order: "canvas files" })).toMatchObject({ outcome: "written" })
    expect(names()).toEqual(["canvas", "files", "zeta"])
    expect(stored).toEqual(["canvas", "files", "zeta", "gone"])
    expect(await agent.call("/", "arrange", { order: "files nope" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("no baba nope") })
    expect(await agent.call("/", "arrange", { order: " " })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("name the babas") })
    expect(names()).toEqual(["canvas", "files", "zeta"])
  })

  it("keeps the order of the babas an arrange leaves unnamed", async () => {
    let stored = ["zeta", "files", "canvas"]
    const { agent } = story(shell({ zeta: counter, files: counter, canvas: counter }, { order: { saved: () => stored, save: (names) => (stored = names) } }))

    await agent.call("/", "arrange", { order: "canvas" })
    expect(stored).toEqual(["canvas", "zeta", "files"])
  })

  it("lists the order another session saved, as it now stands", () => {
    let stored = ["files"]
    const { agent } = story(shell({ zeta: counter, files: counter }, { order: { saved: () => stored, save: () => {} } }))
    const names = () => (agent.sees("/")!.babas as { name: string }[]).map((it) => it.name)

    expect(names()).toEqual(["files", "zeta"])
    stored = ["zeta"]
    expect(names()).toEqual(["zeta", "files"])
  })

  it("offers arrange only where there are babas to arrange", () => {
    expect(story(shell({ counter })).agent.sees("/")!.arrange).toBeUndefined()
    expect(story(shell({ counter, files: counter })).agent.sees("/")!.arrange).toMatchObject({ name: "arrange" })
  })

  it("keeps an order's first mention and drops names that are not babas", () => {
    expect(arranged(["a", "b", "c", "g"], ["c", "x", "c", "a"], new Set(["b"]))).toEqual(["c", "a", "g", "b"])
  })

  it("gives a baba one tab: opening it again, by anyone, focuses that tab", async () => {
    const { agent, person } = story(shell({ counter }))

    await person.call("/", "open", { name: "counter" })
    await person.call("/", "open", { name: "counter" })
    await agent.call("/", "open", { name: "counter" })
    expect(agent.sees("/")!.tabs).toMatchObject([{ at: "/counter", n: 1 }])
  })

  it("lists unloadable babas as broken and preserves their open tabs until fixed", async () => {
    const why = "Unexpected end of file"
    const { agent } = story(shell({ counter }, { broken: { queue: why } }))
    const home = agent.sees("/")!

    expect(home.babas).toEqual([
      { name: "counter", description: "counts things", open: expect.objectContaining({ name: "open" }) },
      { name: "queue", broken: `the queue baba does not load (${why}); fix its code, and it is loaded again` },
    ])
    expect(await agent.call("/", "open", { name: "queue" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("not offered") })
    expect(await agent.call("/", "open", { name: "counter" })).toMatchObject({ outcome: "written" })
  })

  it("lets anyone open a baba's tab, and brings it to the front only for an agent; an older shell's two tabs of one baba keep the first", async () => {
    const s = shell({ counter })
    const { agent, person } = story(s)

    await person.call("/", "open", { name: "counter" })
    expect(agent.sees("/")!.tabs).toEqual([expect.objectContaining({ at: "/counter", n: 1, surface: "counter" })])
    expect((agent.sees("/")!.tabs as Record<string, unknown>[])[0]!.unacknowledged).toBeUndefined()
    expect(agent.sees("/")!.pointed).toBeUndefined()

    await agent.call("/", "open", { name: "counter" })
    expect(agent.sees("/")!.tabs).toHaveLength(1)
    expect(agent.sees("/")!.pointed).toMatchObject({ at: "/counter" })

    const restored = s.view(
      s.restore!({
        next: 3,
        tabs: [
          { n: 1, surface: "counter", model: { n: 0, note: "" }, acked: true },
          { n: 2, surface: "counter", model: { n: 0, note: "" } },
        ],
      }),
      "/",
      "agent"
    )!.tabs as Record<string, unknown>[]

    expect(restored).toMatchObject([{ at: "/counter", n: 1 }])
    expect(restored).toHaveLength(1)
  })

  it("names the skill that teaches each open tab", async () => {
    const { agent } = story(shell({ counter, files: counter }, { skillOf: (name) => (name === "files" ? ".agents/skills/files/SKILL.md" : undefined) }))

    await agent.call("/", "open", { name: "files" })
    await agent.call("/", "open", { name: "counter" })
    expect(agent.sees("/")!.tabs).toMatchObject([{ at: "/files", skill: ".agents/skills/files/SKILL.md" }, { at: "/counter" }])
    expect((agent.sees("/")!.tabs as Record<string, unknown>[])[1]!.skill).toBeUndefined()
  })
})

type Root = { mode: string }

const set = action({
  name: "set",
  description: "set the mode",
  subject: {},
  inputs: { mode: "string" },
  update: (m: Root, { mode }): Update<Root, never> => ({ model: { ...m, mode } }),
})
const rootPages = view([set], {
  "/": () => ({ title: "Babavoss" }),
  "/skills": () => ({ title: "Skills", skills: [{ at: "/skills/review" }] }),
  "/skills/review": () => ({ at: "/skills/review", title: "Review" }),
  "/settings": (m) => ({ title: "Settings", mode: m.mode, set: set.bind({}) }),
})
// The root skill's baba as the shell holds it: its routes are the root's own places.
const babavoss = baba<Root, never, never>({
  description: "the root skill",
  init: () => ({ mode: "system" }),
  update: (m, msg) => (msg.kind === "call" ? rootPages.update(m, msg) : { model: m }),
  view: rootPages.view,
  run: async () => {},
  failed: () => undefined as never,
})

describe("the root's own places", () => {
  it("are /skills and /settings, read and acted at by their paths, with no tab of their own", async () => {
    const { agent, person } = story(shell({ babavoss, counter }))
    const root = agent.sees("/")!

    expect(root.places).toEqual([
      { at: "/skills", title: "Skills", surface: "babavoss" },
      { at: "/settings", title: "Settings", surface: "babavoss" },
    ])
    expect(root.tabs).toEqual([])
    expect((root.babas as { name: string }[]).map((b) => b.name)).toEqual(["counter"])
    expect(root.empty).toBeUndefined()
    expect(addressed("/skills/review")).toEqual({ name: "babavoss", path: "/skills/review" })
    expect(agent.sees("/skills")).toMatchObject({ title: "Skills", skills: [{ at: "/skills/review" }] })
    expect(agent.sees("/skills/review")).toEqual({ at: "/skills/review", title: "Review" })
    expect(await agent.call("/settings", "set", { mode: "dark" })).toMatchObject({ outcome: "written", view: { mode: "dark" } })
    await person.call("/settings", "set", { mode: "light" })
    expect(agent.sees("/settings")).toMatchObject({ mode: "light" })
  })

  it("are opened and closed by no one, and stay when every tab is closed", async () => {
    const { agent, person } = story(shell({ babavoss, counter }))

    expect(await agent.call("/", "open", { name: "babavoss" })).toMatchObject({ outcome: "refused" })
    expect(await person.call("/", "close", { n: 0 })).toMatchObject({ outcome: "refused" })
    await agent.call("/", "open", { name: "counter" })
    await person.call("/", "close", { n: 1 })
    expect(agent.sees("/")!.tabs).toEqual([])
    expect(agent.sees("/settings")).toMatchObject({ mode: "system" })
  })

  it("are shown at their paths, as a tab's are", async () => {
    const { agent, person } = story(shell({ babavoss }))

    expect(await agent.call("/", "show", { at: "/skills/review" })).toMatchObject({ outcome: "written" })
    expect(person.sees("/")!.pointed).toMatchObject({ at: "/skills/review" })
    expect(await agent.call("/", "show", { at: "/settings" })).toMatchObject({ outcome: "written" })
    expect(person.sees("/")!.pointed).toMatchObject({ at: "/settings" })
  })

  it("are the same places on the page as on the server, and names no baba can take", () => {
    for (const { at } of PLACES) {
      expect(addressed(`${at}/x`)).toEqual({ name: "babavoss", path: `${at}/x` })
      expect(placeOf(`${at}/x`)).toEqual({ key: ROOT, route: `${at}/x` })
      expect(RESERVED).toContain(at.slice(1))
    }
  })

  it("are the places the root skill's baba offers its page's switch", () => {
    expect(story(rootSkill).person.sees("/")!.places).toEqual(PLACES.map(({ at, title }) => ({ at, title })))
  })

  it("are left out of an arrange, which orders the other babas alone", async () => {
    let stored: string[] = []
    const s = shell({ zeta: counter, files: counter, babavoss }, { order: { saved: () => stored, save: (names) => (stored = names) } })
    const { agent, person } = story(s)

    expect(await person.call("/", "arrange", { order: "files zeta" })).toMatchObject({ outcome: "written" })
    expect(stored).toEqual(["files", "zeta"])
    expect(await agent.call("/", "arrange", { order: "babavoss" })).toMatchObject({ outcome: "refused" })
    // Beside the root alone there is nothing to arrange.
    expect(story(shell({ babavoss, files: counter })).agent.sees("/")!.arrange).toBeUndefined()
  })
})

describe("a pattern of a list's actions", () => {
  const offer = (name: string, fixed: Record<string, string>, open: Record<string, string> = {}, description = "") => ({ name, fixed, open, description })
  const rows = [3, 5, 12].map((n) => ({ at: `/issues/${n}`, n, title: `Issue ${n}` }))

  it("folds identical row actions into one pattern", () => {
    const at = (path: string) => {
      const n = path.split("/").at(-1)!

      return [offer("note", { n }, { text: "line" }, "replaces its note"), ...(n === "5" ? [offer("approve", { n })] : [])]
    }

    expect(patterned(rows, at)).toEqual({ at: "/issues/N", offers: [offer("note", { n: "N" }, { text: "line" }, "replaces its note"), offer("approve", { n: "N" })] })
  })

  it("omits actions whose inputs vary or have fewer than 2 rows", () => {
    const at = (path: string) => {
      const n = path.split("/").at(-1)!

      return [offer("start", { n }, { lane: n === "3" ? "1..5" : "1..3" }), offer("tag", { n, tag: '"x"' })]
    }

    expect(patterned(rows, at)).toBeUndefined()
    expect(patterned(rows.slice(0, 1), () => [offer("done", { n: "3" })])).toBeUndefined()
    expect(patterned([{ at: "/a" }, { at: "/b" }], () => [offer("done", {})])).toBeUndefined()
  })
})
