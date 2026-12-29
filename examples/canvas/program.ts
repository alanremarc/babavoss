// The program of a canvas: cards placed in space, the links between them, and the groups that follow from where they stand

import { CARD_WIDTH, GRID, numberOf, rowsOf, SIDES, snap } from "./facts.ts"
import type { CanvasFacts, CardFact, LinkFact, Side } from "./facts.ts"
import { tellCanvas } from "./text.ts"

interface Card {
  readonly id: string
  readonly title: string
  readonly text: string
  readonly x: number
  readonly y: number
}

interface CanvasState {
  readonly about: string
  readonly cards: readonly Card[]
  readonly links: readonly LinkFact[]
  /** The number the next card gets. An id is never used twice, so a note about `c3` stays about that card. */
  readonly nextCard: number
}

const SCHEMAS = ["canvas/1"] as const

const MAX_ABOUT = 200
const MAX_TITLE = 80
const MAX_TEXT = 2000
const MAX_LABEL = 40
const MAX_CARDS = 200
/** How far from the middle a card can stand, in either direction. */
const MAX_AWAY = 100_000

/** How far apart the program puts two cards of one group. */
const GAP = 60
/** Two cards no further apart than this stand close: they are in one group. */
const CLOSE = 80
/** How far from everything else a new group starts. */
const APART = 200
/** How much wider than tall the canvas should grow. */
const WIDER = 1.6

const HEAD = 44
const LINE = 18
const FOOT = 12
const CHARS_PER_LINE = 34
const MAX_LINES = 6

// Geometry: a card's size, which cards stand close, and where a new one lands

/** The height of a card: its title, then up to six lines of its text. */
function heightOf(text: string): number {
  if (text === "") {
    return HEAD
  }
  const lines = text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / CHARS_PER_LINE)), 0)

  return HEAD + Math.min(lines, MAX_LINES) * LINE + FOOT
}

const factOf = (card: Card): CardFact => ({ ...card, h: heightOf(card.text) })

interface Point {
  readonly x: number
  readonly y: number
}

interface Box extends Point {
  readonly h: number
}

/** The space between two cards: below zero when they overlap. */
function spaceBetween(a: Box, b: Box): number {
  const across = Math.abs(a.x - b.x) - CARD_WIDTH
  const down = a.y < b.y ? b.y - (a.y + a.h) : a.y - (b.y + b.h)

  return Math.max(across, down)
}

const topOf = (cards: readonly CardFact[]): number => Math.min(...cards.map((card) => card.y))
const leftOf = (cards: readonly CardFact[]): number => Math.min(...cards.map((card) => card.x))

/** The groups of cards that stand close, each in reading order, the groups in reading order too. */
function groupsOf(cards: readonly CardFact[]): CardFact[][] {
  const left = new Set(cards)
  const groups: CardFact[][] = []

  for (const first of cards) {
    if (!left.delete(first)) {
      continue
    }
    const group = [first]

    // The group grows while it is walked: each new member brings the cards close to it.
    for (const member of group) {
      for (const other of left) {
        if (spaceBetween(member, other) <= CLOSE) {
          left.delete(other)
          group.push(other)
        }
      }
    }
    groups.push(rowsOf(group).flat())
  }

  return groups.sort((a, b) => topOf(a) - topOf(b) || leftOf(a) - leftOf(b))
}

const isFree = (spot: Box, others: readonly CardFact[]): boolean =>
  others.every((other) => spaceBetween(spot, other) >= GRID)

/** A free place beside a card: right against that side if nothing stands there, else further along it. */
function placeBeside(anchor: CardFact, side: Side, h: number, others: readonly CardFact[]): Point {
  const start: Record<Side, Point> = {
    right: { x: anchor.x + CARD_WIDTH + GAP, y: anchor.y },
    left: { x: anchor.x - CARD_WIDTH - GAP, y: anchor.y },
    below: { x: anchor.x, y: Math.ceil((anchor.y + anchor.h + GAP) / GRID) * GRID },
    above: { x: anchor.x, y: Math.floor((anchor.y - h - GAP) / GRID) * GRID },
  }
  const step = side === "below" || side === "above" ? { x: GRID, y: 0 } : { x: 0, y: GRID }
  let spot = start[side]

  while (!isFree({ ...spot, h }, others)) {
    spot = { x: spot.x + step.x, y: spot.y + step.y }
  }

  return spot
}

/**
 * A place away from every card, where a new group starts. Groups stand in rows: the new one goes to the end of a row,
 * level with its groups, or starts a row under all of them. Across counts less than down, so the canvas grows wider
 * than tall, like a screen.
 */
function placeApart(h: number, others: readonly CardFact[]): Point {
  if (others.length === 0) {
    return { x: 0, y: 0 }
  }
  const upTo = (n: number): number => Math.ceil(n / GRID) * GRID
  const left = leftOf(others)
  const top = topOf(others)
  const under = upTo(Math.max(...others.map((card) => card.y + card.h)) + APART)
  let best = { x: left, y: under, far: under - top }

  for (const y of new Set(groupsOf(others).map(topOf))) {
    const inRow = others.filter((card) => card.y < y + h + APART && card.y + card.h > y - APART)
    const x = upTo(Math.max(...inRow.map((card) => card.x + CARD_WIDTH)) + APART)
    const far = Math.max((x - left) / WIDER, y - top)

    if (far < best.far) {
      best = { x, y, far }
    }
  }

  return { x: best.x, y: best.y }
}

// Actions: what each one takes, and which can succeed now

const WHERE = "near= puts it beside that card and into its group (side= right, below, left or above; right if left out)"

const PLACE: Readonly<Record<string, ActionParam>> = {
  near: { type: "string", description: "a card's id" },
  side: { type: "string", description: SIDES.join(", ") },
  x: { type: "number" },
  y: { type: "number" },
}

const ACTIONS = {
  about: {
    name: "about",
    description: "Say which question this canvas explores",
    params: { text: { type: "string", required: true } },
  },
  add: {
    name: "add",
    description: `Add a card. ${WHERE}. Without near= it starts a new group`,
    params: { title: { type: "string", required: true }, text: { type: "string" }, ...PLACE },
  },
  write: {
    name: "write",
    description: "Change a card's title, its text, or both",
    params: { id: { type: "string", required: true }, title: { type: "string" }, text: { type: "string" } },
  },
  move: {
    name: "move",
    description: `Move a card. ${WHERE}`,
    params: { id: { type: "string", required: true }, ...PLACE },
  },
  remove: {
    name: "remove",
    description: "Remove a card and its links",
    params: { id: { type: "string", required: true } },
  },
  link: {
    name: "link",
    description: "Say how one card bears on another, or change what an existing link says",
    params: {
      from: { type: "string", required: true },
      to: { type: "string", required: true },
      label: { type: "string", description: "a few words, such as: so, because, but, example of" },
    },
  },
  unlink: {
    name: "unlink",
    description: "Remove the link from one card to another",
    params: { from: { type: "string", required: true }, to: { type: "string", required: true } },
  },
  clear: {
    name: "clear",
    description: "Remove every card and link, and keep the question. Only when the person asks",
  },
} as const satisfies Record<string, ActionSpec>

type ActionName = keyof typeof ACTIONS

/** What changes the cards that are there. Only what can succeed now: a link needs two cards. */
function onCards(state: CanvasState): ActionName[] {
  return [
    ...(state.cards.length > 0 ? (["write", "move", "remove"] as const) : []),
    ...(state.cards.length > 1 ? (["link"] as const) : []),
    ...(state.links.length > 0 ? (["unlink"] as const) : []),
  ]
}

function offered(state: CanvasState): ActionName[] {
  return [
    "about",
    ...(state.cards.length < MAX_CARDS ? (["add"] as const) : []),
    ...onCards(state),
    ...(state.cards.length > 0 ? (["clear"] as const) : []),
  ]
}

const cardIdOf = (route: string): string => (route.startsWith("/card/") ? route.slice("/card/".length) : "")

/** What can be done at a route: all of it on the map, only card changes at a card, and nothing where no card is. */
function offeredAt(state: CanvasState, route: string): ActionName[] {
  if (route === "/") {
    return offered(state)
  }

  return state.cards.some((card) => card.id === cardIdOf(route)) ? onCards(state) : []
}

const specsOf = (names: readonly ActionName[]): ActionSpec[] => names.map((name) => ACTIONS[name])

// The view

function viewOf(state: CanvasState, route: string): SessionView {
  const cards = state.cards.map(factOf)
  const groups = groupsOf(cards)
  const facts: CanvasFacts = {
    about: state.about,
    cards: groups.flat(),
    links: state.links,
    groups: groups.map((group) => group.map((card) => card.id)),
  }
  const title = state.about || "A canvas without a question"
  const actions = specsOf(offeredAt(state, route))

  if (route === "/") {
    return { route, title, facts: { ...facts }, actions }
  }

  const card = cards.find((one) => one.id === cardIdOf(route))

  if (!card) {
    return { route, title, facts: { ...facts, missing: route }, actions, links: ["/"] }
  }

  return { route, title: card.title, facts: { ...facts, card: card.id }, actions, links: ["/"] }
}

// Mutations: each reads its params, names every gap in one refusal, or makes the next state

/** What an action comes to: the next state with one line that says what changed, or why it was refused. */
type Outcome = { readonly next: CanvasState; readonly summary: string } | { readonly refused: string }

/** Reads the params of one call and collects everything wrong with them, so one refusal names every gap. */
function readParams(action: ActionName, payload: unknown, state: CanvasState) {
  const given = (typeof payload === "object" && payload !== null ? payload : {}) as Readonly<Record<string, unknown>>
  const gaps: string[] = []
  const known = Object.keys((ACTIONS[action] as ActionSpec).params ?? {})
  const ids = state.cards.map((card) => card.id).join(", ") || "there is no card"
  const has = (key: string): boolean => given[key] !== undefined && given[key] !== null

  for (const key of Object.keys(given).filter((one) => !known.includes(one))) {
    gaps.push(`${key}= is no param of ${action} (${known.join(", ") || "it takes none"})`)
  }

  /** A param as words. `null` when it was left out or cannot be read. */
  const words = (key: string): string | null => {
    const value = given[key]

    if (!has(key)) {
      return null
    }
    if (typeof value === "object") {
      gaps.push(`${key}= is not plain text`)

      return null
    }

    return String(value).trim()
  }

  const text = (key: string, max: number, need: "required" | "optional" | "may be empty"): string | undefined => {
    if (!has(key) && need === "required") {
      gaps.push(`${key}= is missing`)
    }
    const said = words(key)

    if (said === "" && need !== "may be empty") {
      gaps.push(`${key}= is empty`)
    }
    if (said !== null && said.length > max) {
      gaps.push(`${key}= has ${said.length} characters, and at most ${max} fit`)
    }

    return said ?? undefined
  }

  const card = (key: string, need: "required" | "optional"): Card | undefined => {
    if (!has(key) && need === "required") {
      gaps.push(`${key}= is missing (a card's id: ${ids})`)
    }
    const id = words(key)
    const found = state.cards.find((one) => one.id === id)

    if (id !== null && !found) {
      gaps.push(`${key}=${id} is no card (${ids})`)
    }

    return found
  }

  const number = (key: string): number | undefined => {
    const said = words(key)

    if (said === null) {
      return undefined
    }
    const n = said === "" ? Number.NaN : Number(said)

    if (!Number.isFinite(n)) {
      gaps.push(`${key}=${said} is not a number`)
    } else if (Math.abs(n) > MAX_AWAY) {
      gaps.push(`${key}=${said} is too far away: at most ${MAX_AWAY} either way`)
    } else {
      return snap(n)
    }

    return undefined
  }

  /** Where a card should go: a point, or a side of another card, or nowhere said. */
  const place = (): { readonly at?: Point; readonly near?: Card; readonly side: Side; readonly said: boolean } => {
    const x = number("x")
    const y = number("y")
    const near = card("near", "optional")
    const toward = words("side") ?? "right"
    const side = SIDES.find((one) => one === toward)

    if (has("x") !== has("y")) {
      gaps.push("x= and y= go together")
    }
    if ((has("x") || has("y")) && has("near")) {
      gaps.push("give near= or x= and y=, not both")
    }
    if (!side) {
      gaps.push(`side=${toward} is not one of ${SIDES.join(", ")}`)
    }
    if (has("side") && !has("near")) {
      gaps.push("side= needs near=")
    }

    return {
      ...(x !== undefined && y !== undefined ? { at: { x, y } } : {}),
      ...(near ? { near } : {}),
      side: side ?? "right",
      said: has("near") || has("x") || has("y"),
    }
  }

  return { gaps, text, card, place }
}

/** "right of c1", "below c1". */
const beside = (side: Side, id: string): string =>
  side === "right" || side === "left" ? `${side} of ${id}` : `${side} ${id}`

const withCard = (state: CanvasState, changed: Card): CanvasState => ({
  ...state,
  cards: state.cards.map((card) => (card.id === changed.id ? changed : card)),
})

function perform(state: CanvasState, action: ActionName, payload: unknown): Outcome {
  const { gaps, text, card, place } = readParams(action, payload, state)
  const refusal = (): Outcome => ({ refused: `${action}: ${gaps.join("; ")}` })

  switch (action) {
    case "about": {
      const about = text("text", MAX_ABOUT, "required")

      if (gaps.length > 0 || about === undefined) {
        return refusal()
      }

      return { next: { ...state, about }, summary: `the canvas explores: ${about}` }
    }

    case "add": {
      const title = text("title", MAX_TITLE, "required")
      const body = text("text", MAX_TEXT, "may be empty") ?? ""
      const { at, near, side } = place()

      if (gaps.length > 0 || title === undefined) {
        return refusal()
      }
      const h = heightOf(body)
      const others = state.cards.map(factOf)
      const spot = at ?? (near ? placeBeside(factOf(near), side, h, others) : placeApart(h, others))
      const id = `c${state.nextCard}`

      return {
        next: { ...state, cards: [...state.cards, { id, title, text: body, ...spot }], nextCard: state.nextCard + 1 },
        summary: near ? `added ${id} ${beside(side, near.id)}` : at ? `added ${id}` : `added ${id} as a new group`,
      }
    }

    case "write": {
      const old = card("id", "required")
      const title = text("title", MAX_TITLE, "optional")
      const body = text("text", MAX_TEXT, "may be empty")

      if (title === undefined && body === undefined) {
        gaps.push("give title=, text=, or both")
      }
      if (gaps.length > 0 || !old) {
        return refusal()
      }

      return {
        next: withCard(state, { ...old, title: title ?? old.title, text: body ?? old.text }),
        summary: `wrote ${old.id}`,
      }
    }

    case "move": {
      const old = card("id", "required")
      const { at, near, side, said } = place()

      if (!said) {
        gaps.push("say where: near= (with side=) or x= and y=")
      }
      if (old && near?.id === old.id) {
        gaps.push("a card cannot stand near itself")
      }
      if (gaps.length > 0 || !old) {
        return refusal()
      }
      const others = state.cards.filter((one) => one.id !== old.id).map(factOf)
      const spot = near ? placeBeside(factOf(near), side, heightOf(old.text), others) : at

      return {
        next: withCard(state, { ...old, ...spot }),
        summary: near ? `moved ${old.id} ${beside(side, near.id)}` : `moved ${old.id}`,
      }
    }

    case "remove": {
      const old = card("id", "required")

      if (gaps.length > 0 || !old) {
        return refusal()
      }
      const links = state.links.filter((link) => link.from !== old.id && link.to !== old.id)
      const gone = state.links.length - links.length

      return {
        next: { ...state, cards: state.cards.filter((one) => one.id !== old.id), links },
        summary: gone > 0 ? `removed ${old.id} and ${gone} of its links` : `removed ${old.id}`,
      }
    }

    case "link": {
      const from = card("from", "required")
      const to = card("to", "required")
      const label = text("label", MAX_LABEL, "may be empty") ?? ""

      if (from && to && from.id === to.id) {
        gaps.push("a card cannot link to itself")
      }
      if (gaps.length > 0 || !from || !to) {
        return refusal()
      }
      const link: LinkFact = { from: from.id, to: to.id, label }
      const known = state.links.some((one) => one.from === from.id && one.to === to.id)

      return {
        next: {
          ...state,
          links: known
            ? state.links.map((one) => (one.from === from.id && one.to === to.id ? link : one))
            : [...state.links, link],
        },
        summary: `${from.id} → ${to.id}${label ? ` (${label})` : ""}`,
      }
    }

    case "unlink": {
      const from = card("from", "required")
      const to = card("to", "required")

      if (from && to && !state.links.some((link) => link.from === from.id && link.to === to.id)) {
        const leaving = state.links.filter((link) => link.from === from.id).map((link) => link.to)

        gaps.push(
          `there is no link from ${from.id} to ${to.id} (${from.id} links to: ${leaving.join(", ") || "nothing"})`
        )
      }
      if (gaps.length > 0 || !from || !to) {
        return refusal()
      }

      return {
        next: { ...state, links: state.links.filter((link) => !(link.from === from.id && link.to === to.id)) },
        summary: `removed the link ${from.id} → ${to.id}`,
      }
    }

    case "clear": {
      if (gaps.length > 0) {
        return refusal()
      }

      return {
        next: { ...state, cards: [], links: [] },
        summary: "removed every card and link",
      }
    }
  }
}

// Boot: an empty canvas, or the saved one once every part of it holds

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function readCard(value: unknown): Card | null {
  if (!isRecord(value)) {
    return null
  }
  const { id, title, text, x, y } = value

  return typeof id === "string" &&
    /^c[1-9]\d*$/.test(id) &&
    typeof title === "string" &&
    typeof text === "string" &&
    Number.isFinite(x) &&
    Number.isFinite(y)
    ? { id, title, text, x: x as number, y: y as number }
    : null
}

function readLink(value: unknown, ids: ReadonlySet<string>): LinkFact | null {
  if (!isRecord(value)) {
    return null
  }
  const { from, to, label } = value

  return typeof from === "string" && typeof to === "string" && typeof label === "string" && ids.has(from) && ids.has(to)
    ? { from, to, label }
    : null
}

/** Takes the saved state, or throws with everything that is wrong with it. A throw leaves what is saved as it is. */
function adopt(found: BabavossFound): CanvasState {
  if (!(SCHEMAS as readonly string[]).includes(found.schema)) {
    throw new Error(
      `this canvas reads ${SCHEMAS.join(", ")}, and the saved state is ${found.schema || "without a schema"}`
    )
  }
  const saved = isRecord(found.state) ? found.state : {}
  const gaps: string[] = []
  const list = (key: "cards" | "links"): readonly unknown[] => {
    const value = saved[key]

    if (Array.isArray(value)) {
      return value
    }
    gaps.push(`${key} is not a list`)

    return []
  }

  if (typeof saved.about !== "string") {
    gaps.push("about is not text")
  }
  const cards = list("cards").flatMap((value, i) => readCard(value) ?? (gaps.push(`cards[${i}] is no card`), []))
  const ids = new Set(cards.map((card) => card.id))
  const links = list("links").flatMap(
    (value, i) => readLink(value, ids) ?? (gaps.push(`links[${i}] is no link between two cards`), [])
  )

  if (ids.size < cards.length) {
    gaps.push("two cards have one id")
  }
  if (!Number.isInteger(saved.nextCard) || cards.some((card) => numberOf(card.id) >= Number(saved.nextCard))) {
    gaps.push("nextCard is not above every card's number")
  }
  if (gaps.length > 0) {
    throw new Error(`this state is not a canvas: ${gaps.join("; ")}`)
  }

  return { about: String(saved.about), cards, links, nextCard: Number(saved.nextCard) }
}

export function createCanvasProgram(): BabavossProgram {
  let state: CanvasState = { about: "", cards: [], links: [], nextCard: 1 }

  return {
    schemas: SCHEMAS,
    about: {
      name: "canvas",
      description: "Draft and explore one question in space: cards, groups of cards, and links between them",
      source: "github:alanremarc/babavoss/examples/canvas",
      version: "1.0.0",
    },
    boot(found) {
      state = found ? adopt(found) : { about: "", cards: [], links: [], nextCard: 1 }
    },
    view: (route) => viewOf(state, route),
    text: tellCanvas,
    act(action, payload, context) {
      const route = context?.route ?? "/"
      const names = offeredAt(state, route)
      const name = names.find((one) => one === action)

      if (!name) {
        const where = route === "/" ? "now" : `at ${route}`
        const can = names.join(", ") || "nothing, the map of the cards is at /"

        return { ok: false, status: 422, reason: `"${action}" cannot be done ${where}. What can: ${can}` }
      }
      const outcome = perform(state, name, payload)

      if ("refused" in outcome) {
        return { ok: false, status: 422, reason: outcome.refused }
      }
      state = outcome.next

      return { ok: true, summary: outcome.summary }
    },
    dump: () => state,
  }
}

if (typeof window !== "undefined") {
  window.__babavossProgram = createCanvasProgram()
}
