// A handle marked agentOnly, as stories: the agent sees it, marked, and calls it; the person, as the page, does neither.
import { expect, test } from "bun:test"
import { action, view } from "../../core/baba/authoring.ts"
import { story } from "../../core/baba/story.ts"
import { baba } from "../../core/baba/baba.ts"
import { whole } from "../../host/runtime/present/present.ts"

type Model = { notes: string[] }

const add = action({
  name: "add",
  description: "Add a note",
  subject: {},
  inputs: { text: "string" },
  update: (m: Model, { text }) => ({ model: { notes: [...m.notes, text] } }),
})
const record = action({
  name: "record",
  description: "Record what was run",
  subject: { n: "number" },
  inputs: { text: "string" },
  agentOnly: true,
  update: (m: Model, { n, text }) => ({ model: { notes: m.notes.map((x, i) => (i === n ? `${x}: ${text}` : x)) } }),
})
const shape = view<Model, never>([add, record], {
  "/": (m) => ({ notes: m.notes.map((text, n) => ({ n, text, record: record.bind({ n }) })), add: add.bind({}) }),
  "/notes/:n": (m, p) => (m.notes[Number(p.n)] === undefined ? undefined : { text: m.notes[Number(p.n)]!, record: record.bind({ n: Number(p.n) }) }),
})
const notes = baba<Model, never, never>({
  description: "Notes",
  init: () => ({ notes: [] }),
  view: shape.view,
  update: (m, msg) => shape.update(m, msg),
  run: async () => {},
  failed: () => {
    throw new Error("no commands")
  },
})

test("the agent is offered a handle the page has no control for, and calls it", async () => {
  const { agent } = story(notes)

  await agent.call("/", "add", { text: "build" })
  expect(agent.offered("/notes/0")).toEqual(["record"])
  expect(await agent.call("/notes/0", "record", { n: 0, text: "green" })).toMatchObject({ outcome: "written" })
  expect(agent.sees("/notes/0")).toMatchObject({ text: "build: green" })
})

test("the person is neither offered it nor can call it, in a row or at its own path", async () => {
  const { agent, person } = story(notes)

  await agent.call("/", "add", { text: "build" })
  expect(person.offered()).toEqual(["add"])
  expect(person.offered("/notes/0")).toEqual([])
  expect(person.sees()).toEqual({ notes: [{ n: 0, text: "build" }], add: expect.objectContaining({ name: "add" }) })

  const answer = await person.call("/notes/0", "record", { n: 0, text: "green" })

  expect(answer).toMatchObject({ outcome: "refused" })
  expect(answer.outcome === "refused" && answer.reason).toStartWith('record {"n":0,"text":"green"} is not offered at /notes/0; offered: nothing')
  expect(agent.sees("/notes/0")).toMatchObject({ text: "build" })
})

test("the agent's text marks it agent only, as baba says it and as a story tells it", () => {
  const { agent } = story(notes, { model: { notes: ["build", "ship"] } })

  expect(whole(agent.sees(), { command: "baba" })).toContain("  record n=N text=string   (agent only) Record what was run")
  expect(whole(agent.sees("/notes/0"), { command: "baba", path: "/notes/0" })).toContain("  record n=0 text=string   (agent only) Record what was run")
  expect(agent.told()).toContain('record: record (agent only) {"n":0} + text:string')
})
