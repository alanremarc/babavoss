// The program of the author blueprint: one round of design on babavoss, kept beside the worktree that holds its draft

import { defineBlueprint, getHost, hostRefusal, registerBaba } from "babavoss/core"
import type { ActionDescriptor, ActResult, BabaProgram, BabaView, Host } from "babavoss/contracts"
import { compare, parseSections, replaceBody, type Comparison, type Section } from "./design.ts"
import { createShell, type ShellStatus } from "./shell.ts"
import { createWorktree, DESIGN_PATH, type Standpoint } from "./worktree.ts"

export type ProposalStatus = "open" | "settled" | "dropped"

export interface Proposal {
  readonly id: number
  text: string
  status: ProposalStatus
  /** Why it was settled or dropped. */
  why: string
  /** The key of the design section it is about, or "". */
  section: string
}

/** The round. The design's text and the shell's code are not here: they are the files of the home. Nor is the running shell. */
export interface Round {
  goal: string
  /** The branch, tag, or commit the round is compared with. */
  base: string
  proposals: Proposal[]
  nextId: number
}

/** What the screen draws of one section. */
export interface SectionFact {
  readonly key: string
  readonly heading: string
  readonly standing: string
  readonly rev: string
  readonly text: string
  readonly was?: string
}

const GOAL_MAX = 200

function refuse(reason: string): ActResult {
  return { ok: false, status: 422, reason }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function idOf(value: unknown): number | null {
  const id = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN

  return Number.isInteger(id) ? id : null
}

function loadRound(saved: unknown): Round {
  if (!isRecord(saved)) {
    throw new Error("the saved state of an author baba must be an object")
  }
  const proposals = (Array.isArray(saved.proposals) ? saved.proposals : []).filter(isRecord).flatMap((p): Proposal[] => {
    const id = idOf(p.id)
    const status = p.status === "settled" || p.status === "dropped" ? p.status : "open"

    return id === null ? [] : [{ id, text: textOf(p.text), status, why: textOf(p.why), section: textOf(p.section) }]
  })

  return {
    goal: textOf(saved.goal),
    base: textOf(saved.base) || "main",
    proposals,
    nextId: Math.max(idOf(saved.nextId) ?? 1, ...proposals.map((p) => p.id + 1)),
  }
}

function counts(proposals: readonly Proposal[]): string {
  const of = (status: ProposalStatus) => proposals.filter((p) => p.status === status).length

  return proposals.length === 0 ? "none" : `${of("open")} open, ${of("settled")} settled, ${of("dropped")} dropped`
}

function proposalFact(p: Proposal): Record<string, unknown> {
  return { status: p.status, text: p.text, ...(p.why ? { why: p.why } : {}), ...(p.section ? { section: p.section } : {}) }
}

function actionsFor(state: Readonly<Round>, hasDesign: boolean, shell: ShellStatus): ActionDescriptor[] {
  const some = (...statuses: ProposalStatus[]) => state.proposals.some((p) => statuses.includes(p.status))
  const id = { type: "number", required: true }
  const actions: ActionDescriptor[] = [
    { name: "goal", description: "Say what this round is after, in one line", params: { text: { type: "string", required: true } } },
    { name: "base", description: "Compare the round with another branch, tag, or commit", params: { ref: { type: "string", required: true } } },
    {
      name: "propose",
      description: "Add a proposal: one change to the design, stated so it can be settled or dropped",
      params: { text: { type: "string", required: true }, section: { type: "string", description: "key of the design section it is about" } },
    },
  ]

  if (some("open")) {
    actions.push(
      { name: "settle", description: "Take an open proposal into the design", params: { id, why: { type: "string" } } },
      { name: "drop", description: "Turn an open proposal down, and say why", params: { id, why: { type: "string", required: true } } },
    )
  }
  if (some("settled", "dropped")) {
    actions.push({ name: "reopen", description: "Open a settled or dropped proposal again", params: { id } })
  }
  if (state.proposals.length > 0) {
    actions.push(
      { name: "reword", description: "Change the text of a proposal", params: { id, text: { type: "string", required: true } } },
      { name: "remove", description: "Take a proposal out of the round, as if it was never made", params: { id } },
    )
  }
  if (hasDesign) {
    actions.push({
      name: "edit",
      description: `Replace the text under one heading of ${DESIGN_PATH}`,
      params: {
        section: { type: "string", required: true, description: "its key" },
        text: { type: "string", required: true, description: "Markdown, without the heading" },
        rev: { type: "string", required: true, description: "the rev you read" },
      },
    })
  }
  actions.push({
    name: "build",
    description: shell.running ? "Build this home's shell again and run that one" : "Build this home's shell and run it on a spare port, beside the live one",
  })
  if (shell.running) {
    actions.push({ name: "stop", description: "Stop the shell of this home" })
  }

  return actions
}

function shellFact(shell: ShellStatus): string {
  if (shell.running) {
    return `runs at ${shell.url ?? "an unknown address"}${shell.builtAt ? `, built ${shell.builtAt}` : ""}`
  }

  return shell.failed ? `does not run: ${shell.failed}` : "does not run"
}

interface Drawn {
  readonly shell: ShellStatus
  readonly stand: Standpoint
  readonly sections: readonly Section[]
  readonly diff: Comparison
}

function baseFact(state: Readonly<Round>, stand: Standpoint): string {
  return stand.baseAt ? `${state.base} at ${stand.baseAt.slice(0, 7)}` : state.base
}

function designFact(drawn: Drawn): string {
  if (drawn.stand.text === null) {
    return `${DESIGN_PATH} is missing`
  }
  const of = (standing: string) => drawn.sections.filter((s) => drawn.diff.standing.get(s.key) === standing).length

  if (drawn.stand.baseAt === null) {
    return `${drawn.sections.length} sections`
  }

  return `${drawn.sections.length} sections: ${of("changed")} changed, ${of("new")} new, ${drawn.diff.removed.length} removed`
}

function sectionFact(section: Section, diff: Comparison): SectionFact {
  const was = diff.was.get(section.key)

  return {
    key: section.key,
    heading: section.heading,
    standing: diff.standing.get(section.key) ?? "unknown",
    rev: section.rev,
    text: section.body,
    ...(was !== undefined ? { was } : {}),
  }
}

export function createAuthor(injected?: Host): BabaProgram {
  const home = createWorktree(() => injected ?? getHost())
  const shell = createShell(() => injected ?? getHost())

  async function draw(state: Readonly<Round>): Promise<Drawn> {
    const stand = await home.look(state.base)
    const sections = stand.text === null ? [] : parseSections(stand.text)
    const base = stand.baseAt === null ? null : parseSections(stand.baseText ?? "")

    return { shell: await shell.look(), stand, sections, diff: compare(sections, base) }
  }

  /** What every route says about the round. */
  function roundFacts(state: Readonly<Round>, drawn: Drawn): Record<string, unknown> {
    return {
      goal: state.goal || "none yet",
      branch: drawn.stand.branch || "unknown",
      base: baseFact(state, drawn.stand),
      ...(drawn.stand.problem ? { problem: drawn.stand.problem } : {}),
      design: designFact(drawn),
      shell: shellFact(drawn.shell),
      proposals: counts(state.proposals),
    }
  }

  async function view(state: Readonly<Round>, route: string): Promise<BabaView> {
    const drawn = await draw(state)
    const { sections, diff } = drawn
    const title = state.goal || "A round without a goal"
    const actions = actionsFor(state, drawn.stand.text !== null, drawn.shell)
    const keysOf = (standing: string) => sections.filter((s) => diff.standing.get(s.key) === standing).map((s) => s.key)

    if (route === "/page") {
      return {
        route,
        title,
        facts: {
          ...roundFacts(state, drawn),
          preview: drawn.shell,
          sections: sections.map((s) => sectionFact(s, diff)),
          removed: diff.removed.map((s) => ({ key: s.key, heading: s.heading, was: s.body })),
          list: state.proposals.map((p) => ({ id: p.id, ...proposalFact(p) })),
        },
        actions,
      }
    }

    if (route === "/design") {
      return {
        route,
        title,
        facts: {
          design: designFact(drawn),
          base: baseFact(state, drawn.stand),
          ...(drawn.stand.problem ? { problem: drawn.stand.problem } : {}),
          sections: sections.map((s) => `${s.key} · ${diff.standing.get(s.key)} · ${s.heading}`),
          ...(diff.removed.length > 0 ? { removed: diff.removed.map((s) => `${s.key} · ${s.heading}`) } : {}),
        },
        actions,
        links: sections.map((s) => `/design/${s.key}`),
      }
    }

    const key = /^\/design\/([a-z0-9-]+)$/.exec(route)?.[1]

    if (key) {
      const found = sections.find((s) => s.key === key)
      const gone = diff.removed.find((s) => s.key === key)

      if (!found) {
        return {
          route,
          title,
          facts: gone
            ? { heading: gone.heading, standing: "removed", was: gone.body }
            : { problem: `the design has no section "${key}"`, sections: sections.map((s) => s.key) },
          actions,
          links: ["/design"],
        }
      }
      const about = state.proposals.filter((p) => p.section === key).map((p) => p.id)

      return {
        route,
        title,
        facts: { ...sectionFact(found, diff), ...(about.length > 0 ? { proposals: about } : {}) },
        actions,
        links: ["/design"],
      }
    }

    const facts: Record<string, unknown> = roundFacts(state, drawn)

    for (const standing of ["changed", "new"]) {
      if (keysOf(standing).length > 0) {
        facts[standing] = keysOf(standing)
      }
    }
    if (diff.removed.length > 0) {
      facts.removed = diff.removed.map((s) => s.key)
    }
    for (const p of state.proposals) {
      facts[`proposal ${p.id}`] = proposalFact(p)
    }

    return { route: "/", title, facts, actions, links: ["/design"] }
  }

  async function edit(payload: Record<string, unknown>, route: string | undefined): Promise<ActResult> {
    const key = textOf(payload.section) || /^\/design\/([a-z0-9-]+)$/.exec(route ?? "")?.[1] || ""
    const text = typeof payload.text === "string" ? payload.text : ""
    const rev = textOf(payload.rev)
    let now: string | null

    try {
      now = await home.read()
    } catch (err) {
      return refuse(hostRefusal(err) ?? String(err))
    }
    if (now === null) {
      return refuse(`${DESIGN_PATH} is missing`)
    }
    const sections = parseSections(now)
    const found = sections.find((s) => s.key === key)

    if (!found || text.trim() === "" || rev === "") {
      const gaps = [
        ...(found ? [] : [`section= (one of: ${sections.map((s) => s.key).join(", ")})`]),
        ...(text.trim() === "" ? ["text= (the new Markdown under the heading)"] : []),
        ...(rev === "" ? ["rev= (the rev you read at /design/<section>)"] : []),
      ]

      return refuse(`edit needs ${gaps.join(" and ")}`)
    }
    if (found.rev !== rev) {
      return refuse(`section "${key}" changed since you read it: its rev is ${found.rev} now. Read /design/${key} again`)
    }
    if (found.body === text.trim()) {
      return refuse(`section "${key}" already has this text`)
    }
    const next = replaceBody(now, key, text)

    if (next === null) {
      return refuse(`the design has no section "${key}"`)
    }
    try {
      await home.write(next)
    } catch (err) {
      return refuse(hostRefusal(err) ?? `could not write ${DESIGN_PATH}: ${err instanceof Error ? err.message : String(err)}`)
    }

    return { ok: true, summary: `wrote section "${key}" to ${DESIGN_PATH}` }
  }

  async function act(state: Round, action: string, payload: unknown, route: string | undefined): Promise<ActResult> {
    const given = isRecord(payload) ? payload : {}
    const text = textOf(given.text)

    if (action === "goal") {
      if (text === "" || text.length > GOAL_MAX || text.includes("\n")) {
        return refuse(`goal needs text= (one line of up to ${GOAL_MAX} characters)`)
      }
      state.goal = text

      return { ok: true, summary: "goal set" }
    }

    if (action === "base") {
      const ref = textOf(given.ref)

      if (ref === "") {
        return refuse("base needs ref= (a branch, tag, or commit)")
      }
      const known = await home.knows(ref)

      if (known !== true) {
        return refuse(typeof known === "string" ? known : `${ref} is no branch, tag or commit here`)
      }
      state.base = ref

      return { ok: true, summary: `the round is compared with ${ref}` }
    }

    if (action === "propose") {
      const section = textOf(given.section)

      if (text === "") {
        return refuse("propose needs text= (the change, in a sentence)")
      }
      if (section !== "") {
        const now = await home.read().catch(() => null)
        const keys = now === null ? [] : parseSections(now).map((s) => s.key)

        if (!keys.includes(section)) {
          return refuse(`section= must be one of: ${keys.join(", ")}`)
        }
      }
      const id = state.nextId

      state.nextId += 1
      state.proposals.push({ id, text, status: "open", why: "", section })

      return { ok: true, summary: `proposal ${id} added` }
    }

    if (action === "edit") {
      return edit(given, route)
    }

    // Building and stopping change the home, not the round: nothing is saved, and gen stays.
    if (action === "build" || action === "stop") {
      const now = action === "build" ? await shell.start() : await shell.stop()

      if (now.failed || now.running !== (action === "build")) {
        return refuse(now.failed ?? `the shell ${action === "build" ? "did not start" : "still runs"}`)
      }

      return { ok: true, quiet: true, summary: action === "build" ? `the shell runs at ${now.url}` : "the shell is stopped" }
    }

    const from: Record<string, readonly ProposalStatus[]> = {
      settle: ["open"],
      drop: ["open"],
      reopen: ["settled", "dropped"],
      reword: ["open", "settled", "dropped"],
      remove: ["open", "settled", "dropped"],
    }
    const allowed = from[action]

    if (!allowed) {
      return refuse(`"${action}" is not an action of a round`)
    }
    const fitting = state.proposals.filter((p) => allowed.includes(p.status))
    const found = fitting.find((p) => p.id === idOf(given.id))
    const why = textOf(given.why)
    const gaps = [
      ...(found ? [] : [`id= (one of: ${fitting.map((p) => p.id).join(", ") || "none"})`]),
      ...(action === "drop" && why === "" ? ["why= (the reason, so the round keeps it)"] : []),
      ...(action === "reword" && text === "" ? ["text= (the new wording)"] : []),
    ]

    if (!found || gaps.length > 0) {
      return refuse(`${action} needs ${gaps.join(" and ")}`)
    }
    if (action === "settle" || action === "drop") {
      found.status = action === "settle" ? "settled" : "dropped"
      found.why = why
    } else if (action === "reopen") {
      found.status = "open"
      found.why = ""
    } else if (action === "reword") {
      found.text = text
    } else {
      state.proposals = state.proposals.filter((p) => p !== found)
    }

    return { ok: true, summary: `proposal ${found.id} ${action === "remove" ? "removed" : action === "reword" ? "reworded" : `is ${found.status}`}` }
  }

  return defineBlueprint<Round>({
    initial: () => ({ goal: "", base: "main", proposals: [], nextId: 1 }),
    load: loadRound,
    view,
    act: (state, action, payload, context) => act(state, action, payload, context?.route),
  })
}

if (typeof window !== "undefined") {
  registerBaba(createAuthor())
}
