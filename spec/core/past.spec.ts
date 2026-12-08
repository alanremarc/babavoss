// Turn-level version history and atomic Undo/Redo/Reset: actor flips group consecutive edits into one version,
// explicit seal closes a turn, undo/redo/reset restore cleanly, and versions persist across restarts.
import { describe, expect, test } from "bun:test"
import { action, view } from "../../framework/core/surface/authoring.ts"
import { run } from "../../framework/core/surface/run.ts"
import { surface } from "../../framework/core/surface/surface.ts"

type Model = { count: number; note: string }

const inc = action({
  name: "inc",
  description: "increment",
  subject: {},
  inputs: {},
  update: (m: Model) => ({ model: { ...m, count: m.count + 1 } }),
})
const say = action({
  name: "say",
  description: "set note",
  subject: {},
  inputs: { text: "string" },
  update: (m: Model, { text }) => ({ model: { ...m, note: text } }),
})
const pages = view([inc, say], { "/": (m) => ({ count: m.count, note: m.note, inc: inc.bind({}), say: say.bind({}) }) })
const counter = surface<Model, { kind: "none" }, never>({
  description: "Counter",
  init: () => ({ count: 0, note: "" }),
  update: (m, msg) => (msg.kind === "call" ? pages.update(m, msg) : { model: m }),
  view: pages.view,
  run: async () => {},
  failed: () => ({ kind: "none" }),
})

const memoryPorts = () => {
  let saved: { model: Model } | undefined
  let pastData: unknown

  return {
    load: () => saved,
    save: (next: { model: Model }) => void (saved = next),
    past: {
      load: () => pastData,
      save: (data: unknown) => void (pastData = data),
    },
  }
}

describe("turn-level past and undo", () => {
  test("groups consecutive mutations per actor into one undoable turn and seals on actor flip or explicit seal", async () => {
    const ports = memoryPorts()
    const rt = run(counter, ports)

    // Person makes 2 edits -> open person stretch.
    await rt.call("/", "inc", {}, "person")
    await rt.call("/", "say", { text: "hi" }, "person")
    expect(rt.model()).toEqual({ count: 1, note: "hi" })
    expect(rt.past()).toMatchObject({ open: { by: "person", ops: 2 }, undo: { by: "person", ops: 2, what: "edits" } })

    // Agent makes 3 edits -> seals person's stretch as v1, opens agent stretch of 3 ops.
    await rt.call("/", "inc", {}, "agent:s1")
    await rt.call("/", "inc", {}, "agent:s1")
    await rt.call("/", "say", { text: "polished" }, "agent:s1")
    expect(rt.model()).toEqual({ count: 3, note: "polished" })
    expect(rt.past()).toMatchObject({
      head: 1,
      list: [{ n: 1, by: "person", ops: 2 }],
      open: { by: "agent", ops: 3 },
      undo: { by: "agent", ops: 3, what: "edits" },
    })

    // 1-click Undo reverts all 3 agent edits atomically back to v1!
    expect(await rt.undo()).toBeUndefined()
    expect(rt.model()).toEqual({ count: 1, note: "hi" })
    expect(rt.past()).toMatchObject({
      head: 1,
      undo: { by: "person", ops: 2, what: "version" },
      redo: { by: "agent", ops: 3, what: "edits" },
    })

    // Redo restores all 3 agent edits.
    expect(await rt.redo()).toBeUndefined()
    expect(rt.model()).toEqual({ count: 3, note: "polished" })

    // Explicit seal commits the agent stretch as v2.
    await rt.seal()
    expect(rt.past()).toMatchObject({
      head: 2,
      list: [
        { n: 1, by: "person", ops: 2 },
        { n: 2, by: "agent", ops: 3 },
      ],
      undo: { by: "agent", ops: 3, what: "version" },
    })

    // Undoing v2 steps back to v1; undoing v1 steps back to v0 (initial state).
    expect(await rt.undo()).toBeUndefined()
    expect(rt.model()).toEqual({ count: 1, note: "hi" })
    expect(await rt.undo()).toBeUndefined()
    expect(rt.model()).toEqual({ count: 0, note: "" })
    expect(await rt.undo()).toBe("nothing to undo")

    // Editing from v0 starts fresh without losing v0 baseline.
    await rt.call("/", "say", { text: "fresh" }, "person")
    expect(rt.model()).toEqual({ count: 0, note: "fresh" })
    expect(await rt.reset()).toBeUndefined()
    expect(rt.model()).toEqual({ count: 0, note: "" })

    await rt.stop()
  })

  test("persists versions across restarts and supports goto", async () => {
    const ports = memoryPorts()
    const first = run(counter, ports)

    await first.call("/", "inc", {}, "person")
    await first.seal()
    await first.call("/", "inc", {}, "agent:s1")
    await first.seal()
    await first.stop()

    const second = run(counter, ports)

    expect(second.past().list.map((v) => v.n)).toEqual([1, 2])
    expect(await second.goto(1)).toBeUndefined()
    expect(second.model()).toEqual({ count: 1, note: "" })
    await second.stop()
  })
})
