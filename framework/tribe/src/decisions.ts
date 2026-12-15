// The decisions put to the person, as Tribe keeps them: the record and its rules as pure functions. Root raises one, a
// question with two to four options; root and members show each option by an exhibit; an enlisted member stands on it in
// a line the person reads as written; only the person picks; root acts on the pick and closes it. Each rule answers the
// new list of decisions, or why it refuses, and a raise answers the decision it raised.
import { find, PERSON, ROOT, who, type Roster } from "./members.ts"

/** What shows an option to the person: a drawing, a page of its own (a mockup, a demo), or a link to something running. */
export type Exhibit = { kind: (typeof KINDS)[number]; body: string }
export type Option = { label: string; gains: string[]; costs: string[]; exhibit?: Exhibit }
/** A member's own word on a decision, in a line: the option it backs, or 0 where it backs none. */
export type Stance = { by: string; option: number; text: string }
export type Decision = { n: number; question: string; blocks: string; options: Option[]; recommend: number; stances: Stance[]; picked: number; closed: boolean; t: number }
type Ruled = Decision[] | { refused: string }

export const KINDS = ["svg", "html", "link"] as const
export const MAX_QUESTION = 90
export const MAX_LINE = 60
export const MAX_STANCE = 90
export const MAX_EXHIBIT = 200_000
const MAX_LABEL = 40
const EARLIER = 8

/** Where a decision stands, and where its options' exhibits are read. */
export const decisionAt = (n: number) => `/members/decisions/${n}`

export const decisionOf = (decisions: Decision[], n: number) => decisions.find((it) => it.n === n)
export const open = (decisions: Decision[]) => decisions.filter((it) => !it.closed)
/** What waits on the person: open and not yet picked. */
export const unpicked = (decisions: Decision[]) => open(decisions).filter((it) => it.picked === 0)
const recall = (decisions: Decision[], n: number, change: (it: Decision) => Decision) => decisions.map((it) => (it.n === n ? change(it) : it))
const openOne = (decisions: Decision[], n: number) => {
  const it = decisionOf(decisions, n)

  return it && !it.closed ? it : undefined
}

/** A decision's options from what root wrote: a label, then lines of `+ gain` and `- cost`, a blank line between options. Or why they do not read. */
export const optionsOf = (text: string): Option[] | string => {
  const blocks = text
    .split(/\n[ \t]*\n/)
    .map((block) => block.split("\n").map((line) => line.trim()).filter(Boolean))
    .filter((lines) => lines.length > 0)
  const how = "an option is a label on a line of its own, then up to four lines of `+ gain` or `- cost`; a blank line parts two options"

  if (blocks.length < 2 || blocks.length > 4) return `a decision has two to four options: ${how}`

  for (const [label = "", ...lines] of blocks) {
    if (/^[+-] /.test(label)) return `an option opens with its label: ${how}`
    if (label.length > MAX_LABEL) return `a label is at most ${MAX_LABEL} characters, read at a glance: "${label}"`
    if (lines.length > 4 || lines.some((line) => !/^[+-] \S/.test(line))) return `under "${label}": ${how}`
    if (lines.some((line) => line.length > MAX_LINE + 2)) return `a gain or a cost is at most ${MAX_LINE} characters: what is longer goes in an exhibit, as a drawing`
  }

  return blocks.map(([label = "", ...lines]) => ({
    label,
    gains: lines.filter((line) => line.startsWith("+")).map((line) => line.slice(2)),
    costs: lines.filter((line) => line.startsWith("-")).map((line) => line.slice(2)),
  }))
}

/** Root puts a decision to the person: a question, what it blocks, its options, and the one root would pick (0 for none). */
export const raise = (
  decisions: Decision[],
  input: { question: string; blocks: string; options: string; recommend: number },
  actor: string,
  t: number,
): { decisions: Decision[]; raised: Decision } | { refused: string } => {
  const { question, blocks, options, recommend } = input
  const read = optionsOf(options)

  if (who(actor) !== ROOT) return { refused: "root puts decisions to the person: say to root what needs the person's judgement" }
  if (!question.trim() || question.trim().length > MAX_QUESTION) return { refused: `a decision's question is 1 to ${MAX_QUESTION} characters: one question, read at a glance` }
  if (blocks.trim().length > MAX_LINE) return { refused: `what a decision blocks is said in at most ${MAX_LINE} characters` }
  if (typeof read === "string") return { refused: read }
  if (!Number.isInteger(recommend) || recommend < 0 || recommend > read.length) return { refused: `recommend is an option's number, 1 to ${read.length}, or 0 for none` }

  const raised: Decision = { n: (decisions.at(-1)?.n ?? 0) + 1, question: question.trim(), blocks: blocks.trim(), options: read, recommend, stances: [], picked: 0, closed: false, t }

  return { decisions: [...decisions, raised], raised }
}

/** Root or a member shows an option to the person, in place of the exhibit it had. */
export const exhibit = (decisions: Decision[], n: number, input: { option: number; kind: Exhibit["kind"]; body: string }, actor: string): Ruled => {
  const { option, kind, body } = input
  const it = openOne(decisions, n)

  if (who(actor) === PERSON) return { refused: "root and members show options" }
  if (!it) return { refused: `no open decision is ${n}` }
  if (!it.options[option - 1]) return { refused: `decision ${n} has options 1 to ${it.options.length}` }
  if (!body.trim() || body.length > MAX_EXHIBIT) return { refused: `an exhibit's body is 1 to ${MAX_EXHIBIT} characters` }
  if (body.startsWith("@")) return { refused: `"${body.slice(0, 60)}" is a file's path, not its text: pass body=@./FILE, the path opening with ./ or /` }
  if (kind === "link" && !/^https?:\/\/\S+$/.test(body.trim())) return { refused: "a link is an http address" }
  if (kind === "svg" && !body.includes("<svg")) return { refused: "an svg exhibit is the text of an <svg> drawing" }

  return recall(decisions, n, (old) => ({ ...old, options: old.options.map((each, i) => (i === option - 1 ? { ...each, exhibit: { kind, body: body.trim() } } : each)) }))
}

/** An enlisted member's own word on a decision, in place of its earlier word. */
export const stand = (decisions: Decision[], roster: Roster, n: number, input: { option: number; text: string }, actor: string): Ruled => {
  const { option, text } = input
  const by = who(actor)
  const it = openOne(decisions, n)

  if (by === PERSON) return { refused: "the person picks; members stand" }
  if (by === ROOT) return { refused: "root's word on a decision is its recommendation, given when it raised the decision" }
  if (!find(roster, by)) return { refused: `${by} is not a member here: root enlists it at /members` }
  if (!it) return { refused: `no open decision is ${n}` }
  if (!Number.isInteger(option) || option < 0 || option > it.options.length) return { refused: `option is 1 to ${it.options.length}, or 0 where you back none` }
  if (!text.trim() || text.trim().length > MAX_STANCE) return { refused: `a stance says why in 1 to ${MAX_STANCE} characters: the person reads it at a glance, and the rest is said to root` }

  return recall(decisions, n, (old) => ({ ...old, stances: [...old.stances.filter((stance) => stance.by !== by), { by, option, text: text.trim() }] }))
}

/** The person's judgement: the option picked; picking again changes it until root closes the decision. */
export const pick = (decisions: Decision[], n: number, option: number, actor: string): Ruled => {
  const it = openOne(decisions, n)

  if (who(actor) !== PERSON) return { refused: "a decision is the person's to pick: tell them in the chat that it waits, and never pick for them" }
  if (!it) return { refused: `no open decision is ${n}` }
  if (!it.options[option - 1]) return { refused: `decision ${n} has options 1 to ${it.options.length}` }

  return recall(decisions, n, (old) => ({ ...old, picked: option }))
}

/** Root closes a decision: it acted on the person's pick, or the decision is no longer needed. */
export const close = (decisions: Decision[], n: number, actor: string): Ruled => {
  if (who(actor) !== ROOT) return { refused: "root closes decisions" }
  if (!openOne(decisions, n)) return { refused: `no open decision is ${n}` }

  return recall(decisions, n, (old) => ({ ...old, closed: true }))
}

/** A decision in a line: where it is, its question, and the label picked, where one is. */
export const brief = (it: Decision) => ({ at: decisionAt(it.n), n: it.n, question: it.question, picked: it.options[it.picked - 1]?.label ?? "" })

/** A decision as it is shown: each option with who stands by it, and its exhibit by kind alone, its body read apart. */
export const shown = (it: Decision) => ({
  at: decisionAt(it.n),
  n: it.n,
  question: it.question,
  blocks: it.blocks,
  recommend: it.recommend,
  picked: it.picked,
  closed: it.closed,
  t: it.t,
  // What is next, and whose it is, said where the decision is read.
  next: it.closed
    ? "closed"
    : it.picked
      ? `the person picked "${it.options[it.picked - 1]?.label}": root acts on it, then closes this decision`
      : "waits on the person's pick: members stand, root and members show options with an exhibit",
  options: it.options.map((option, i) => ({
    k: i + 1,
    label: option.label,
    gains: option.gains,
    costs: option.costs,
    exhibit: option.exhibit ? `${option.exhibit.kind} at ${decisionAt(it.n)}/exhibits/${i + 1}` : "",
    stances: it.stances.filter((stance) => stance.option === i + 1).map(({ by, text }) => ({ by, text })),
  })),
  against: it.stances.filter((stance) => stance.option === 0).map(({ by, text }) => ({ by, text })),
})

/** The decisions closed last, a line each. */
export const earlier = (decisions: Decision[]) => decisions.filter((it) => it.closed).slice(-EARLIER).map(brief)

/** The picks root has not acted on, as root's needs list them. */
export const picks = (decisions: Decision[]) =>
  open(decisions)
    .filter((it) => it.picked > 0)
    .map((it) => ({ name: PERSON, why: `picked "${it.options[it.picked - 1]?.label}" on decision ${it.n} (${it.question}): act on it, then close it at ${decisionAt(it.n)}` }))

const isDecision = (value: unknown): value is Decision => {
  const it = value as Partial<Decision> | null

  return !!it && typeof it.n === "number" && typeof it.question === "string" && Array.isArray(it.options) && Array.isArray(it.stances) && typeof it.picked === "number"
}

/** The decisions from what was kept, or none where nothing fits: a session kept before decisions were Tribe's. */
export const restoredDecisions = (saved: unknown): Decision[] => {
  const kept = (saved as { decisions?: unknown } | null | undefined)?.decisions

  return Array.isArray(kept) ? kept.filter(isDecision).map((it) => ({ ...it, blocks: it.blocks ?? "", recommend: it.recommend ?? 0, closed: it.closed === true, t: it.t ?? 0 })) : []
}
