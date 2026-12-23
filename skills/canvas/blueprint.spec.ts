// Specs of a canvas: what an agent reads and may do, where cards land, and that the text hides and invents nothing

import { describe, expect, it } from "bun:test"
import { formatViewRead, OTHER_ACTIONS_KEY, saidParts, story } from "babavoss/core"
import { createCanvas } from "./blueprint.ts"
import { canvasFacts, CARD_WIDTH } from "./facts.ts"

const canvas = () => story({ skill: "canvas", create: () => createCanvas() })

/** A canvas with a question, a group of three, a card on its own, and two links. */
async function drafted() {
  const a = await canvas()

  await a.person.act("about", { text: "How are a baba's two views made?" })
  await a.person.act("add", { title: "One view, two tellings", text: "The program says once what is true and what can be done." })
  await a.person.act("add", { title: "text(view)", text: "Ordered parts, each with its actions.", near: "c1" })
  await a.person.act("add", { title: "The screen", near: "c1", side: "below" })
  await a.person.act("add", { title: "Sessions" })
  await a.person.act("link", { from: "c1", to: "c2", label: "so" })
  await a.person.act("link", { from: "c4", to: "c2" })

  return a
}

describe("canvas", () => {
  it("tells an agent what an empty canvas is for and how to begin", async () => {
    const a = await canvas()

    expect(formatViewRead("canvas", (await a.agent.view("/")).read)).toMatchInlineSnapshot(`
      "canvas / (gen 0) — A canvas without a question

      This canvas has no question yet. Ask the person what it should explore, then say it.
        - about(text:string) — Say which question this canvas explores

      You and the person think here in space, on one canvas.
      - A card holds one idea. Give it a title that can stand alone.
      - Cards that stand close form a group. Put a card near the one it belongs with, and start a new group for a new line of thought.
      - A link says how one card bears on another: so, because, but, example of.
      - Where the person put a card is part of what they mean. Move or rewrite their cards only when they ask.
        - add(title:string, near?:string, side?:string, text?:string, x?:number, y?:number) — Add a card. near= puts it beside that card and into its group (side= right, below, left or above; right if left out). Without near= it starts a new group

      There is no card yet."
    `)
  })

  it("tells the cards by group, and later only what changed", async () => {
    const a = await drafted()

    expect(formatViewRead("canvas", (await a.agent.view("/")).read)).toMatchInlineSnapshot(`
      "canvas / (gen 7) — How are a baba's two views made?

      This canvas explores: How are a baba's two views made?
        - about(text:string) — Say which question this canvas explores

      You and the person think here in space, on one canvas.
      - A card holds one idea. Give it a title that can stand alone.
      - Cards that stand close form a group. Put a card near the one it belongs with, and start a new group for a new line of thought.
      - A link says how one card bears on another: so, because, but, example of.
      - Where the person put a card is part of what they mean. Move or rewrite their cards only when they ask.
        - add(title:string, near?:string, side?:string, text?:string, x?:number, y?:number) — Add a card. near= puts it beside that card and into its group (side= right, below, left or above; right if left out). Without near= it starts a new group

      A group of 3, row by row: c1 c2 / c3

      c1 One view, two tellings
         The program says once what is true and what can be done.
         → c2 (so)

      c2 text(view)
         Ordered parts, each with its actions.
         ← c1 (so) · ← c4

      c3 The screen

      On its own: c4

      c4 Sessions
         → c2

      To change what is there:
        - write(id:string, text?:string, title?:string) — Change a card's title, its text, or both
        - move(id:string, near?:string, side?:string, x?:number, y?:number) — Move a card. near= puts it beside that card and into its group (side= right, below, left or above; right if left out)
        - remove(id:string) — Remove a card and its links
        - link(from:string, to:string, label?:string) — Say how one card bears on another, or change what an existing link says
        - unlink(from:string, to:string) — Remove the link from one card to another"
    `)

    expect(await a.agent.act("move", { id: "c4", near: "c2", side: "below" }, { gen: a.gen })).toMatchObject({
      ok: true,
      summary: "moved c4 below c2",
    })
    expect(formatViewRead("canvas", (await a.agent.view("/")).read)).toMatchInlineSnapshot(`
      "canvas / (diff gen 7 -> 8)

      A group of 4, row by row: c1 c2 / c3 c4

      no longer said: alone"
    `)
  })

  it("tells one card whole at its own route, and offers there only what changes cards", async () => {
    const a = await drafted()

    expect(formatViewRead("canvas", (await a.agent.view("/card/c2")).read)).toMatchInlineSnapshot(`
      "canvas /card/c2 (gen 7) — text(view)

      c2 text(view)
      Ordered parts, each with its actions.

      It stands in a group of 3, row by row: c1 c2 / c3
      Its place: x 300, y 0.

      ← c1 One view, two tellings (so)
      ← c4 Sessions

      To change it, use id=c2:
        - write(id:string, text?:string, title?:string) — Change a card's title, its text, or both
        - move(id:string, near?:string, side?:string, x?:number, y?:number) — Move a card. near= puts it beside that card and into its group (side= right, below, left or above; right if left out)
        - remove(id:string) — Remove a card and its links
        - link(from:string, to:string, label?:string) — Say how one card bears on another, or change what an existing link says
        - unlink(from:string, to:string) — Remove the link from one card to another

      links: /"
    `)
    expect(formatViewRead("canvas", (await a.agent.view("/card/c9")).read)).toMatchInlineSnapshot(`
      "canvas /card/c9 (gen 7) — How are a baba's two views made?

      There is no card at /card/c9. The map of the cards is at /

      links: /"
    `)
  })

  it("places every offered action in its text and names every card, on every route", async () => {
    const a = await drafted()

    for (const route of ["/", "/card/c1", "/card/c4"]) {
      const { view } = await a.agent.view(route, { full: true })
      const said = saidParts(view)
      const words = said.map((part) => part.said).join("\n")

      expect(said.some((part) => part.key === OTHER_ACTIONS_KEY)).toBe(false)
      for (const action of view.actions) {
        expect(words).toContain(`- ${action.name}(`)
      }
      if (route === "/") {
        for (const card of canvasFacts(view.facts).cards) {
          expect(words).toContain(`${card.id} ${card.title}`)
        }
      }
    }
  })

  it("offers only what can succeed, and a refusal names every gap", async () => {
    const a = await canvas()
    const names = async () => (await a.agent.view("/", { full: true })).view.actions.map((action) => action.name)

    expect(await names()).toEqual(["about", "add"])
    expect(await a.agent.act("write", { id: "c1", text: "x" }, { gen: 0 })).toMatchObject({
      status: 422,
      reason: '"write" cannot be done now. What can: about, add',
    })
    expect(await a.agent.act("add", { title: "", side: "up", x: "1" }, { gen: 0 })).toMatchObject({
      status: 422,
      gen: 0,
      reason: "add: title= is empty; x= and y= go together; side=up is not one of right, below, left, above; side= needs near=",
    })

    await a.agent.act("add", { title: "First" }, { gen: 0 })
    expect(await names()).toEqual(["about", "add", "write", "move", "remove"])
    await a.agent.act("add", { title: "Second", near: "c1" }, { gen: 1 })
    expect(await names()).toEqual(["about", "add", "write", "move", "remove", "link"])
    await a.agent.act("link", { from: "c1", to: "c2" }, { gen: 2 })
    expect(await names()).toContain("unlink")

    expect(await a.agent.act("link", { from: "c1", to: "c1" }, { gen: 3 })).toMatchObject({ status: 422, reason: "link: a card cannot link to itself" })
    expect(await a.agent.act("unlink", { from: "c2", to: "c1" }, { gen: 3 })).toMatchObject({
      status: 422,
      reason: "unlink: there is no link from c2 to c1 (c2 links to: nothing)",
    })
    expect(await a.agent.act("move", { id: "c7" }, { gen: 3 })).toMatchObject({
      status: 422,
      reason: "move: id=c7 is no card (c1, c2); say where: near= (with side=) or x= and y=",
    })
    expect(await a.agent.act("move", { id: "c1", near: "c1" }, { gen: 3 })).toMatchObject({ status: 422, reason: "move: a card cannot stand near itself" })
    expect(a.gen).toBe(3)
  })

  it("refuses an action from an old gen", async () => {
    const a = await canvas()

    await a.agent.view("/")
    await a.person.act("add", { title: "The person was here" })
    expect(await a.agent.act("add", { title: "Too late" }, { gen: 0 })).toMatchObject({ ok: false, status: 409, currentGen: 1 })
  })

  it("puts a card beside another without covering any, and keeps a new group apart", async () => {
    const a = await canvas()

    await a.person.act("add", { title: "Anchor", text: "One line." })
    await a.person.act("add", { title: "Right", near: "c1" })
    await a.person.act("add", { title: "Right again", near: "c1" })
    await a.person.act("add", { title: "Below", near: "c1", side: "below" })
    await a.person.act("add", { title: "Elsewhere" })

    const facts = canvasFacts((await a.person.view("/")).view.facts)
    const at = (id: string) => facts.cards.find((card) => card.id === id)!

    expect(at("c2")).toMatchObject({ x: at("c1").x + CARD_WIDTH + 60, y: at("c1").y })
    expect(at("c3").x).toBe(at("c2").x)
    expect(at("c3").y).toBeGreaterThanOrEqual(at("c2").y + at("c2").h + 20)
    expect(at("c4")).toMatchObject({ x: at("c1").x, y: 140 })
    expect(facts.groups).toEqual([["c1", "c2", "c3", "c4"], ["c5"]])

    // New groups stand in rows, away from every card, and the canvas grows wider than tall.
    await a.person.act("add", { title: "A third group" })
    await a.person.act("add", { title: "A fourth group" })
    const grown = canvasFacts((await a.person.view("/")).view.facts)

    expect(grown.groups).toHaveLength(4)
    expect(grown.cards.find((card) => card.id === "c5")).toMatchObject({ x: 0, y: 400 })
    expect(grown.cards.find((card) => card.id === "c6")).toMatchObject({ x: 440, y: 400 })
    expect(grown.cards.find((card) => card.id === "c7")).toMatchObject({ x: 740, y: 0 })
    await a.person.act("remove", { id: "c6" })
    await a.person.act("remove", { id: "c7" })

    await a.person.act("move", { id: "c5", near: "c4", side: "below" })
    expect(canvasFacts((await a.person.view("/")).view.facts).groups).toHaveLength(1)

    await a.person.act("move", { id: "c5", x: 2011, y: -9 })
    expect(canvasFacts((await a.person.view("/")).view.facts).cards.find((card) => card.id === "c5")).toMatchObject({ x: 2020, y: 0 })
  })

  it("removes a card with its links, and never gives its id to another", async () => {
    const a = await drafted()

    expect(await a.person.act("remove", { id: "c2" })).toMatchObject({ ok: true, summary: "removed c2 and 2 of its links" })
    await a.person.act("add", { title: "Later" })

    const facts = canvasFacts((await a.person.view("/")).view.facts)

    expect(facts.links).toEqual([])
    expect(facts.cards.map((card) => card.id).sort()).toEqual(["c1", "c3", "c4", "c5"])
  })

  it("shows the same in its next run, and refuses a state that is no canvas", async () => {
    const a = await drafted()

    expect((await a.roundTrip("/")).identical).toBe(true)
    expect((await a.roundTrip("/card/c1")).identical).toBe(true)
    await expect(a.boot({ form: "canvas/1", version: "", body: { cards: "none" } })).rejects.toThrow("this state is not a canvas")
  })

  it("takes a canvas saved before forms existed, and refuses another form by its name", async () => {
    const a = await drafted()
    const body = await a.dump()

    await a.boot(null)
    expect(await a.dump()).toEqual({ about: "", cards: [], links: [], nextCard: 1 })
    await a.boot({ form: "", version: "", body })
    expect(await a.dump()).toEqual(body)
    await expect(a.boot({ form: "canvas/2", version: "", body })).rejects.toThrow("canvas/2")
  })
})
