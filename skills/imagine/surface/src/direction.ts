// Direction, imagine's half in words: the change a session is heading for, held by root as its focus and read by the
// person in ten seconds. It keeps the person's own words where the session started and at each turn since, what root
// understands they want now, the rail of the direction's steps, what is next and who moves, and what is not settled. Root
// writes it; the person marks a line of what root understood as off, and alone finalizes and reopens. It lives in the
// surface model, kept with the session. Its one link to the boards is a step's picture: the board that pictures it.
import { action, PERSON, type Update } from "babavoss/core"
import type { Source } from "./files.ts"

export type Turn = { said: string; so: string; t: number }
type Line = { text: string; off: boolean }
/** A rail step; `board`, where it has one, is the `SOURCE/SLUG` of the board that pictures it. */
export type Step = { state: (typeof STEPS)[number]; step: string; note: string; board?: string }
type Final = { t: number; note: string }
export type Direction = {
  name: string
  line: string
  turns: Turn[]
  understood: Line[]
  rail: Step[]
  next: { text: string; who: (typeof MOVERS)[number] }
  open: string[]
  final: Final | null
}
/** What direction reads of the whole model: itself, and which boards stand on disk, for a step's picture. */
type Holds = { direction: Direction; boards: { source: Source; name: string; board: { title: string } }[]; seen: boolean }

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const PICTURE = /^(tracked|local)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/
const MAX_NAME = 32
const MAX_LINE = 120
const MAX_SAID = 280
const MAX_SO = 120
const MAX_UNDERSTOOD = 160
const MOST_UNDERSTOOD = 7
const MAX_STEP = 32
const MAX_NOTE = 90
const MOST_STEPS = 9
const MAX_OPEN = 90
const MOST_OPEN = 5
const MAX_NEXT = 120
const MAX_FINAL = 280
const STEPS = ["done", "now", "next", "skipped"] as const
const MOVERS = ["root", "person"] as const

export const EMPTY: Direction = { name: "", line: "", turns: [], understood: [], rail: [], next: { text: "", who: "root" }, open: [], final: null }

const lines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean)
/** Why a root's call is refused before it is read: the person's own, or a direction the person finalized. */
const barred = (d: Direction, actor: string) =>
  actor === PERSON
    ? "the person steers in the chat, and root writes the direction"
    : d.final
      ? "the person finalized this direction: it changes no more until the person reopens it on the page"
      : undefined
const personOnly = "is the person's alone, by a click on the page: put it to them in the chat, never do it for them"
const found = (m: Holds, source: string, name: string) => m.boards.find((b) => b.source === source && b.name === name)

/** A call of root's that writes the direction: refused for the person, and for root once the person finalized. */
function rootOnly<M extends Holds, A>(update: (d: Direction, args: A, t: number, m: M) => Update<Direction, never>) {
  return (m: M, args: A, call: { actor: string; t?: number }): Update<M, never> => {
    const why = barred(m.direction, call.actor)

    if (why) return { refused: why }
    const r = update(m.direction, args, call.t ?? 0, m)

    return "refused" in r ? r : { model: { ...m, direction: r.model } }
  }
}

/** A call that is the person's alone. */
function personal<M extends Holds, A>(update: (d: Direction, args: A, t: number) => Update<Direction, never>) {
  return (m: M, args: A, call: { actor: string; t?: number }): Update<M, never> => {
    const r = update(m.direction, args, call.t ?? 0)

    return "refused" in r ? r : { model: { ...m, direction: r.model } }
  }
}

/** The direction's handles over a model that holds it. */
export function directionActions<M extends Holds>() {
  const set = action({
    name: "set",
    description: `name the direction and say its change: name, a short name the person can say, lowercase words joined by hyphens, at most ${MAX_NAME} characters; line, the change in one sentence of at most ${MAX_LINE}`,
    subject: {},
    inputs: { name: "string", line: { type: "string", kind: "line" } },
    update: rootOnly<M, { name: string; line: string }>((d, { name, line }) => {
      if (!NAME.test(name) || name.length > MAX_NAME) return { refused: `a name is lowercase words joined by hyphens, at most ${MAX_NAME} characters, such as shared-desk` }
      if (!line.trim() || line.trim().length > MAX_LINE) return { refused: `a line is the change in one sentence of 1 to ${MAX_LINE} characters` }

      return { model: { ...d, name, line: line.trim() } }
    }),
  })

  const turn = action({
    name: "turn",
    description: `record what the person said that steers, in their own words, at most ${MAX_SAID} characters, and so, what follows from it in at most ${MAX_SO}. The first is where the session started, and its so may be empty`,
    subject: {},
    inputs: { said: { type: "string", kind: "line" }, so: { type: "string", kind: "line" } },
    update: rootOnly<M, { said: string; so: string }>((d, { said, so }, t) => {
      if (!said.trim() || said.trim().length > MAX_SAID) return { refused: `said is the person's own words, 1 to ${MAX_SAID} characters: cut to what steers` }
      if (so.trim().length > MAX_SO) return { refused: `so is what follows, in at most ${MAX_SO} characters` }
      if (d.turns.length > 0 && !so.trim()) return { refused: "a turn says so: what follows from it, in a few words" }

      return { model: { ...d, turns: [...d.turns, { said: said.trim(), so: so.trim(), t }] } }
    }),
  })

  const understand = action({
    name: "understand",
    description: `rewrite what root understands the person wants now, whole: one line each, at most ${MOST_UNDERSTOOD} lines of ${MAX_UNDERSTOOD} characters. A line whose text is unchanged keeps the person's mark`,
    subject: {},
    inputs: { lines: { type: "string", kind: "markdown" } },
    update: rootOnly<M, { lines: string }>((d, args) => {
      const texts = lines(args.lines)

      if (texts.length > MOST_UNDERSTOOD) return { refused: `at most ${MOST_UNDERSTOOD} lines: what root understands is read at a glance` }
      if (texts.some((text) => text.length > MAX_UNDERSTOOD)) return { refused: `a line is at most ${MAX_UNDERSTOOD} characters` }

      return { model: { ...d, understood: texts.map((text) => ({ text, off: d.understood.some((it) => it.text === text && it.off) })) } }
    }),
  })

  const rail = action({
    name: "rail",
    description:
      `lay the direction's steps, whole: a line each, \`state | step | note | board\`; state is ${STEPS.join(", ")}, one step at most is now; ` +
      `a step is at most ${MAX_STEP} characters, a note ${MAX_NOTE}; at most ${MOST_STEPS} steps; ` +
      "board, where a board pictures the step, is its SOURCE/SLUG, such as tracked/system-map",
    subject: {},
    inputs: { steps: { type: "string", kind: "markdown" } },
    update: rootOnly<M, { steps: string }>((d, { steps }, _, m) => {
      const rows = lines(steps).map((line) => line.split("|").map((part) => part.trim()))
      const out: Step[] = []

      if (rows.length > MOST_STEPS) return { refused: `at most ${MOST_STEPS} steps: a rail is the direction from far above` }

      for (const [state = "", step = "", note = "", board = ""] of rows) {
        if (!STEPS.some((it) => it === state)) {
          return { refused: `a step is \`state | step | note | board\`, its state one of ${STEPS.join(", ")}: "${state}" is none` }
        }
        if (!step || step.length > MAX_STEP) return { refused: `a step is named in 1 to ${MAX_STEP} characters: "${step}"` }
        if (note.length > MAX_NOTE) return { refused: `a step's note is at most ${MAX_NOTE} characters: "${step}"` }
        if (out.some((it) => it.step === step)) return { refused: `two steps are named "${step}"` }
        if (board) {
          const [, source = "", name = ""] = PICTURE.exec(board) ?? []

          if (!source) return { refused: `a step's board is SOURCE/SLUG, its source tracked or local, such as tracked/system-map: "${board}" is not` }
          if (!m.seen) return { refused: "the boards are not read yet: lay the rail again in a moment" }
          if (!found(m, source, name)) return { refused: `no board ${board}: create it first, or name one that stands` }
        }

        out.push({ state: state as Step["state"], step, note, ...(board ? { board } : {}) })
      }

      if (out.filter((it) => it.state === "now").length > 1) return { refused: "one step at most is now" }

      return { model: { ...d, rail: out } }
    }),
  })

  const next = action({
    name: "next",
    description: `say what happens next, in one line of at most ${MAX_NEXT} characters, and who moves: root or the person`,
    subject: {},
    inputs: { text: { type: "string", kind: "line" }, who: { type: "string", choices: MOVERS } },
    update: rootOnly<M, { text: string; who: (typeof MOVERS)[number] }>((d, { text, who }) => {
      if (text.trim().length > MAX_NEXT) return { refused: `next is one line of at most ${MAX_NEXT} characters` }

      return { model: { ...d, next: { text: text.trim(), who } } }
    }),
  })

  const open = action({
    name: "open",
    description: `say what is not settled, whole: one point a line, at most ${MOST_OPEN} points of ${MAX_OPEN} characters; empty when all is settled`,
    subject: {},
    inputs: { points: { type: "string", kind: "markdown" } },
    update: rootOnly<M, { points: string }>((d, { points }) => {
      const all = lines(points)

      if (all.length > MOST_OPEN) return { refused: `at most ${MOST_OPEN} points: settle one, or keep the ones that steer` }
      if (all.some((point) => point.length > MAX_OPEN)) return { refused: `a point is at most ${MAX_OPEN} characters` }

      return { model: { ...d, open: all } }
    }),
  })

  const off = action({
    name: "off",
    description: "mark line k of what root understood as not what the person wants, or unmark it: the person's alone, by a click; root takes it up in the chat",
    subject: {},
    inputs: { k: "number" },
    update: (m: M, args: { k: number }, call): Update<M, never> => {
      if (call.actor !== PERSON) return { refused: `marking a line off ${personOnly}` }

      return personal<M, { k: number }>((d, { k }) => {
        if (d.final) return { refused: "the direction is final: reopen it first" }
        if (!d.understood[k - 1]) return { refused: `no line ${k}: there are ${d.understood.length}` }

        return { model: { ...d, understood: d.understood.map((it, i) => (i === k - 1 ? { ...it, off: !it.off } : it)) } }
      })(m, args, call)
    },
  })

  const finalize = action({
    name: "finalize",
    description: `end the direction, with the person's note of at most ${MAX_FINAL} characters, empty or not: the person's alone, by a click; root's actions are refused until the person reopens it`,
    subject: {},
    inputs: { note: { type: "string", kind: "line" } },
    update: (m: M, args: { note: string }, call): Update<M, never> => {
      if (call.actor !== PERSON) return { refused: `finalizing ${personOnly}` }

      return personal<M, { note: string }>((d, { note }, t) => {
        if (note.trim().length > MAX_FINAL) return { refused: `a note is at most ${MAX_FINAL} characters` }

        return { model: { ...d, final: { t, note: note.trim() } } }
      })(m, args, call)
    },
  })

  const reopen = action({
    name: "reopen",
    description: "open a finalized direction again, as it stood: the person's alone, by a click",
    subject: {},
    inputs: {},
    update: (m: M, _, call): Update<M, never> => {
      if (call.actor !== PERSON) return { refused: `reopening ${personOnly}` }

      return { model: { ...m, direction: { ...m.direction, final: null } } }
    },
  })

  return { set, turn, understand, rail, next, open, off, finalize, reopen }
}

const standing = (d: Direction) => (d.final ? "final" : (d.rail.find((step) => step.state === "now")?.step ?? "shaping"))

/** The direction as `/` shows it: each step's picture computed against the boards on disk, a deleted one read as missing. */
export function directionView<M extends Holds>(m: M, handles: ReturnType<typeof directionActions<M>>) {
  const d = m.direction
  const { set, turn, understand, rail, next, open, off, finalize, reopen } = handles

  return {
    name: d.name,
    line: d.line,
    standing: standing(d),
    started: d.turns[0] ? { said: d.turns[0].said, so: d.turns[0].so, t: d.turns[0].t } : null,
    turns: d.turns.slice(1),
    understood: d.understood.map((it, i) => ({ k: i + 1, text: it.text, off: it.off })),
    rail: d.rail.map(({ board, ...step }) => {
      if (!board) return step
      const [source = "", name = ""] = board.split("/")
      const item = found(m, source, name)

      return { ...step, board: { at: `/boards/${source}/${name}`, ...(item ? { title: item.board.title } : m.seen ? { missing: true } : {}) } }
    }),
    next: d.next,
    open: d.open,
    final: d.final,
    root: { set: set.bind({}), turn: turn.bind({}), understand: understand.bind({}), rail: rail.bind({}), next: next.bind({}), open: open.bind({}) },
    person: { off: off.bind({}), ...(d.final ? { reopen: reopen.bind({}) } : { finalize: finalize.bind({}) }) },
  }
}

/** A kept direction, where it fits; empty where it does not. */
export function restoreDirection(saved: unknown): Direction {
  const kept = (saved && typeof saved === "object" ? saved : {}) as Partial<Direction>

  return {
    name: typeof kept.name === "string" ? kept.name : "",
    line: typeof kept.line === "string" ? kept.line : "",
    turns: Array.isArray(kept.turns) ? kept.turns : [],
    understood: Array.isArray(kept.understood) ? kept.understood : [],
    rail: Array.isArray(kept.rail) ? kept.rail : [],
    next: kept.next && typeof kept.next.text === "string" ? kept.next : EMPTY.next,
    open: Array.isArray(kept.open) ? kept.open : [],
    final: kept.final ?? null,
  }
}
