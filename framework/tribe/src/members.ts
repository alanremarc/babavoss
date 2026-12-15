// A session's members and the mail between them, as Tribe keeps them: the record and its rules as pure functions.
// Root enlists a member with a framing and a task; the member joins the session by `baba join`, and its calls carry its
// name. Before it stops a member rests, saying how it stands; root rests one that stopped without. Who needs root is read
// from how things stand now, never from what just happened. Each rule answers a new roster, or why it refuses.
import { isPerson } from "../../core/session.ts"

export type State = "working" | "waiting" | "done" | "stopped"
export type Member = {
  name: string
  framing: string
  task: string
  /** The model that runs it, as root named it; empty where it did not. */
  model: string
  state: State
  /** Whom it waits on, where it waits. */
  on: string
  /** Its result, or what it needs, in a few lines: said when it rested. */
  note: string
  /** When it came to stand as it stands, in ms. */
  since: number
  /** The last message it has read. */
  heard: number
}
export type Message = { n: number; from: string; to: string; text: string; t: number }
export type Roster = { members: Member[]; messages: Message[] }
type Ruled = Roster | { refused: string }

export const ROOT = "root"
export const PERSON = "person"
export const ALL = "all"
/** The path beside the desks where the decisions stand: no member takes its name. */
export const DECISIONS = "decisions"
export const RESTS = ["done", "waiting", "stopped"] as const
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MAX_TEXT = 4000
const MAX_NOTE = 1200
const MAX_NAME = 40
const ROOT_MAIL = 10
const SHEET_MAIL = 40
const TO_ROOT = "the person talks only with root: say it to root, and root puts to the person what needs their judgement"

export const ROOT_MEMBER: Member = {
  name: ROOT,
  framing: "the whole, and the person's intent",
  task: "Decides the framings, starts the members, wakes who needs it, weighs what they produced, and puts to the person what is the person's to judge.",
  model: "",
  state: "working",
  on: "",
  note: "",
  since: 0,
  heard: 0,
}

/** A session with root alone: what a session kept before members were Tribe's loads as. */
export const alone = (): Roster => ({ members: [ROOT_MEMBER], messages: [] })

/** The desk of a member, by its name. */
export const deskOf = (name: string) => `/members/${name}`

/** Who called, by the name Tribe knows: the person, a member that joined by `baba join`, or root, the session's own agent. */
export const who = (actor: string) => (isPerson(actor) ? PERSON : actor.startsWith("member:") ? actor.slice("member:".length) : ROOT)

/** Why a name cannot be a member's; undefined where it can. */
export const misnamed = (name: string): string | undefined =>
  NAME.test(name) && name.length <= MAX_NAME && ![ROOT, PERSON, ALL, DECISIONS].includes(name)
    ? undefined
    : `a member's name is lowercase words joined by hyphens, such as stall-hunter, at most ${MAX_NAME} characters, and not root, person, all or decisions`

export const find = (roster: Roster, name: string) => roster.members.find((member) => member.name === name)
export const last = (roster: Roster) => roster.messages.at(-1)?.n ?? 0
const names = (roster: Roster) => roster.members.map((member) => member.name).join(", ")
const put = (roster: Roster, name: string, change: (member: Member) => Member): Roster => ({
  ...roster,
  members: roster.members.map((member) => (member.name === name ? change(member) : member)),
})
const said = (roster: Roster, from: string, to: string, text: string, t: number): Roster => ({ ...roster, messages: [...roster.messages, { n: last(roster) + 1, from, to, text, t }] })

/** The mail a member has not read: to it or to all, by another, after what it heard. Root keeps no count: its reads open with what changed. */
export const unread = (roster: Roster, member: Member) =>
  member.name === ROOT ? [] : roster.messages.filter((message) => message.n > member.heard && message.from !== member.name && (message.to === member.name || message.to === ALL))

/** The mail to root, or to all by another: the last of it, as root's reads show it. Root keeps no count, so nothing here is ever unread. */
export const toRoot = (roster: Roster) => roster.messages.filter((message) => message.from !== ROOT && (message.to === ROOT || message.to === ALL)).slice(-ROOT_MAIL)

/** Why a member cannot be waited on now, as the one who would wait is told; undefined while it works. */
export const idle = (roster: Roster, name: string, waiter: string): string | undefined => {
  const it = find(roster, name)

  if (name === ROOT) return undefined
  if (name === PERSON) return "the person talks only with root: wait on root, and say to root what you need decided"
  if (!it) return `no member is named ${name}: ${names(roster)}`
  if (it.state === "waiting" && it.on === waiter) return `${name} waits on you: decide it yourself, or say to root what the two of you cannot settle`
  if (it.state === "waiting") return `${name} itself waits on ${it.on}, and does not work now: say to ${name} what you need, so root wakes it, or go on without it`
  if (it.state !== "working") return `${name} is ${it.state} and writes nothing more unless woken: read what it left, or say to ${name} what you need, so root wakes it`

  return undefined
}

/** Why a member needs root now, read from how things stand; undefined where it does not. */
export const needs = (roster: Roster, member: Member): string | undefined => {
  const mail = unread(roster, member).length
  const on = find(roster, member.on)

  if (member.state === "working") return undefined
  if (member.state === "stopped") return "stopped without saying how it stands: resume it, or rest it as done"
  if (mail > 0) return `has ${mail} message${mail === 1 ? "" : "s"} it has not read`
  if (member.state === "waiting" && member.on === ROOT) return `waits on you: ${member.note || "it did not say for what"}`
  if (member.state === "waiting" && on && on.state !== "working") return `waits on ${on.name}, who is ${on.state}`

  return undefined
}

/** Root puts a member on, as working, or sets one who is there to work again. */
export const enlist = (roster: Roster, input: { name: string; framing: string; task: string; model: string }, actor: string, t: number): Ruled => {
  const { name, framing, task, model } = input
  const known = find(roster, name)

  if (who(actor) !== ROOT) return { refused: "root enlists members" }

  const bad = misnamed(name)

  if (bad) return { refused: bad }
  if (!framing.trim() || !task.trim()) return { refused: "a member has a framing and a task" }

  const member: Member = { name, framing: framing.trim(), task: task.trim(), model: model.trim(), state: "working", on: "", note: "", since: t, heard: known?.heard ?? last(roster) }

  return known ? put(roster, name, () => member) : { ...roster, members: [...roster.members, member] }
}

/** Root takes a member off; what it said stays. */
export const retire = (roster: Roster, name: string, actor: string): Ruled => {
  if (who(actor) !== ROOT) return { refused: "root retires members" }
  if (name === ROOT) return { refused: "root is not retired: it is the session's own agent" }
  if (!find(roster, name)) return { refused: `no member to retire is named ${name}` }

  return { ...roster, members: roster.members.filter((member) => member.name !== name) }
}

/** One says something to a member by name, to root, or to all. */
export const say = (roster: Roster, to: string, text: string, actor: string, t: number): Ruled => {
  const from = who(actor)

  if (from === PERSON || to === PERSON) return { refused: TO_ROOT }
  if (!find(roster, from)) return { refused: `${from} is not a member here: root enlists it at /members, then it joins with \`baba join\`` }
  if (to !== ALL && !find(roster, to)) return { refused: `no member is named ${to}: ${names(roster)}, or all` }
  if (to === from) return { refused: "a message is to another, or to all" }
  if (!text.trim()) return { refused: "a message says something" }
  if (text.length > MAX_TEXT) return { refused: `a message is at most ${MAX_TEXT} characters: put the work on the surface it belongs to, or in a file, and say where` }

  return said(roster, from, to, text.trim(), t)
}

/** A member says how it stands before it stops; root rests one that stopped without resting. */
export const rest = (roster: Roster, name: string, input: { state: (typeof RESTS)[number]; on: string; note: string; heard: number }, actor: string, t: number): Ruled => {
  const { state, note, heard } = input
  const on = input.on.trim()
  const caller = who(actor)
  const self = name === caller
  const member = find(roster, name)

  if (!member) return { refused: `${name} is not a member here` }
  if (member.name === ROOT) return { refused: "root does not rest: it is woken whenever a member stops" }
  if (!self && caller !== ROOT) return { refused: `this is ${name}'s desk: a member rests itself, at its own desk, ${deskOf(caller)}; root rests one that stopped without resting` }
  if (note.length > MAX_NOTE) return { refused: `a note is at most ${MAX_NOTE} characters: the work goes on the surface it belongs to, or in a file the note names` }
  if (state === "waiting" && !on) return { refused: "a member that waits names whom it waits on: on=NAME, or root" }
  if (state === "waiting" && on === member.name) return { refused: "a member waits on another" }
  if (self && state === "stopped") return { refused: "stopped is what root says of a member that stopped without resting: rest as done, or as waiting on someone" }

  if (self && heard > latest(roster, member)) return { refused: `heard is the number of the last message you read: your desk, ${deskOf(name)}, says latest ${latest(roster, member)}` }

  const mail = self ? unread(roster, { ...member, heard }) : []

  if (mail.length) {
    return { refused: `mail came that you have not read: ${mail.map((message) => `[${message.n}] from ${message.from}`).join(", ")}. Read your desk, ${deskOf(name)}, act on it, then rest with heard=${latest(roster, member)}` }
  }

  const why = state === "waiting" ? idle(roster, on, member.name) : undefined

  if (why) return { refused: why }

  return put(roster, name, (it) => ({
    ...it,
    state,
    on: state === "waiting" ? on : "",
    // The member's own note stands; root's is taken only where it left none. Root resting it as done wants nothing more of it, its mail too.
    note: self ? note.trim() || it.note : it.note || note.trim(),
    since: t,
    heard: self ? Math.min(heard, last(roster)) : state === "done" ? last(roster) : it.heard,
  }))
}

/** Root resumes a member, and says why: the why is mailed to it, and it stands as working again. */
export const wake = (roster: Roster, name: string, why: string, actor: string, t: number): Ruled => {
  if (who(actor) !== ROOT) return { refused: "root wakes members" }
  if (!find(roster, name) || name === ROOT) return { refused: `no member to wake is named ${name}` }
  if (!why.trim()) return { refused: "say why it is woken: the member reads it first" }

  return put(said(roster, ROOT, name, why.trim(), t), name, (it) => ({ ...it, state: "working", on: "", since: t }))
}

/** A member as the roster lists it: how it stands, never its framing or task, which its desk shows. */
export const row = (roster: Roster, member: Member) => ({
  at: deskOf(member.name),
  name: member.name,
  model: member.model,
  state: member.state,
  on: member.on,
  note: member.note,
  since: member.since,
  unread: unread(roster, member).length,
})

/** Who needs root, and why. */
export const waiting = (roster: Roster) => roster.members.flatMap((member) => (member.name === ROOT ? [] : [{ name: member.name, why: needs(roster, member) ?? "" }])).filter((it) => it.why)

/** The mail to a member or to all, by another, and the mail by it: the last of it, as its page shows it: its inbox and its outbox. */
export const mailOf = (roster: Roster, name: string) =>
  roster.messages.filter((message) => message.from === name || (message.from !== name && (message.to === name || message.to === ALL))).slice(-SHEET_MAIL)

/** The last message a member is to read, to it or to all: what it rests with as heard. Mail between others moves it not, so its desk reads the same. */
export const latest = (roster: Roster, member: Member) =>
  roster.messages.reduce((n, message) => (message.from !== member.name && (message.to === member.name || message.to === ALL) ? Math.max(n, message.n) : n), member.heard)

/** A member's desk: who it is, its task, the others by their framings and how they stand, and the mail it has not read. */
export const desk = (roster: Roster, member: Member) => ({
  ...row(roster, member),
  framing: member.framing,
  task: member.task,
  others: roster.members
    .filter((other) => other.name !== member.name)
    .map((other) => ({ name: other.name, framing: other.framing, state: other.state, on: other.on, note: other.note })),
  inbox: unread(roster, member),
  latest: latest(roster, member),
  said: roster.messages.filter((message) => message.from === member.name).length,
})

const isMember = (value: unknown): value is Member => {
  const it = value as Partial<Member> | null

  return (
    !!it &&
    typeof it.name === "string" &&
    typeof it.framing === "string" &&
    typeof it.task === "string" &&
    typeof it.state === "string" &&
    ["working", ...RESTS].includes(it.state) &&
    typeof it.heard === "number"
  )
}
const isMessage = (value: unknown): value is Message => {
  const it = value as Partial<Message> | null

  return !!it && typeof it.n === "number" && typeof it.from === "string" && typeof it.to === "string" && typeof it.text === "string"
}

/** The roster from what was kept, or root alone where nothing fits: a session kept before members were Tribe's. */
export const restored = (saved: unknown): Roster => {
  const kept = saved as Partial<Roster> | null | undefined
  const members = Array.isArray(kept?.members) && kept.members.every(isMember) ? kept.members : undefined

  if (!members?.some((member) => member.name === ROOT)) return alone()

  return {
    members: members.map((member) => ({ ...member, model: typeof member.model === "string" ? member.model : "", on: member.on ?? "", note: member.note ?? "", since: member.since ?? 0 })),
    messages: Array.isArray(kept?.messages) ? kept.messages.filter(isMessage).map((message) => ({ ...message, t: message.t ?? 0 })) : [],
  }
}
