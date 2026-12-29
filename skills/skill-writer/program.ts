// The skill-writer program: one skill's cases, notes and proposals, beside a map of its files read fresh for every view

import { ROOT_FILE, routeOf, skillFacts } from "./facts.ts"
import type { CaseFact, NoteFact, OpenFile, ProposalFact, SkillFacts } from "./facts.ts"
import { isMarkdown, mapSkill } from "./skill.ts"
import { tellSkill } from "./text.ts"

const SCHEMAS = ["skill-writer/1"] as const

/** Where a project, or a person in their home folder, keeps skills. */
const PLACES = ["skills", ".claude/skills", ".agents/skills", ".codex/skills"] as const
const FOLDER = /^(?:\.(?:claude|agents|codex)\/)?skills\/([a-z0-9]+(?:-[a-z0-9]+)*)$/

/** The parts of a skill that an agent reads or runs. A program, a screen and a build beside them are code. */
const PARTS = ["references", "scripts", "assets", "babas", "tools"] as const
const GENERATED = /^babas\/[^/]+\/assets\/build(?:\/|$)/
const FILE = new RegExp(`^(?:SKILL\\.md|(?:${PARTS.join("|")})/.+)$`)

const LIST = "List the skill's files"
const READ = "Read a file of the skill"
const WRITE = "Write an accepted proposal"
const WATCH = "Watch the skill's files"

interface Proposal {
  readonly id: string
  readonly file: string
  /** Null for a new file. */
  readonly old: string | null
  /** Null to delete the file. */
  readonly new: string | null
  readonly why: string
  /** The note it answers. */
  readonly note?: string
}

interface Declined extends Proposal {
  readonly because: string
}

interface State {
  readonly folder: string
  readonly cases: readonly CaseFact[]
  readonly notes: readonly NoteFact[]
  readonly proposals: readonly Proposal[]
  /** What the person turned down, so that nobody proposes it again. */
  readonly declined: readonly Declined[]
  /** The number of the next id. No id is used twice. */
  readonly next: number
}

const EMPTY: State = { folder: "", cases: [], notes: [], proposals: [], declined: [], next: 1 }

const text = (description: string): ActionParam => ({ type: "string", required: true, description })
const maybe = (description: string, type = "string"): ActionParam => ({ type, description })

const ACTIONS = {
  folder: {
    description: "Say where the skill lives, also when it is not written yet",
    params: { path: text(`its folder in the workdir: ${PLACES.map((place) => `${place}/<name>`).join(", ")}`) },
  },
  case: {
    description: "Keep a request that should start the skill, or one that should not",
    params: {
      ask: text("the request, in the person's words"),
      fires: { type: "boolean", required: true, description: "true when the skill should start" },
    },
  },
  note: {
    description: "Keep what went wrong when the skill was used, or a question for the person",
    params: { text: text("expected X, got Y, did Z; or the question") },
  },
  propose: {
    description: "Offer the person one exact change",
    params: {
      file: text("SKILL.md, or a path in references/, scripts/, assets/, babas/ or tools/"),
      why: text("what the change is for, in one line"),
      old: maybe("the text to replace, which the file must hold once; leave it out for a new file"),
      new: maybe("the text to put there; empty takes old out"),
      delete: maybe("true to delete the file", "boolean"),
      note: maybe("the id of the note it answers"),
    },
  },
  accept: {
    description: "Write a proposal to its file. Only on the person's word",
    params: { id: text("such as p3") },
  },
  decline: {
    description: "Turn a proposal down. Only on the person's word",
    params: { id: text("such as p3"), because: maybe("the person's reason") },
  },
  drop: { description: "Take out a case, a note, or a proposal of your own", params: { id: text("such as n2") } },
} as const satisfies Record<string, Omit<ActionSpec, "name">>

type ActionName = keyof typeof ACTIONS

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const nameOf = (folder: string): string => FOLDER.exec(folder)?.[1] ?? ""

const countOf = (whole: string, part: string): number => whole.split(part).length - 1

/** The whole lines in which two texts differ. */
export function changedLines(before: string, after: string): { line: number; removed: string; added: string } {
  const a = before ? before.replace(/\n$/, "").split("\n") : []
  const b = after ? after.replace(/\n$/, "").split("\n") : []
  let start = 0
  let end = 0

  while (start < Math.min(a.length, b.length) && a[start] === b[start]) {
    start += 1
  }
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) {
    end += 1
  }

  return {
    line: start + 1,
    removed: a.slice(start, a.length - end).join("\n"),
    added: b.slice(start, b.length - end).join("\n"),
  }
}

/** The files of the skill as they are now. */
interface Files {
  readonly paths: readonly string[]
  readonly texts: ReadonlyMap<string, string>
  readonly trouble?: string
}

export function createSkillWriterProgram(host: () => BabavossHost = () => window.__babavossHost!): BabavossProgram {
  let state = EMPTY
  let watched = new Set<string>()

  const at = (path: string): string => (path ? `${state.folder}/${path}` : state.folder)

  /** Every folder is watched for itself. One that is not there yet, or a host that watches nothing, costs only the refresh. */
  const watch = async (dir: string): Promise<void> => {
    if (!watched.has(dir)) {
      watched.add(dir)
      await host()
        .fs.watch({ label: WATCH, path: dir })
        .catch(() => watched.delete(dir))
    }
  }

  const list = async (path: string): Promise<readonly string[] | null> => {
    const { entries } = await host().fs.read({ label: LIST, path: at(path), listDir: true })

    await watch(at(path))

    return entries ?? null
  }

  const read = (path: string): Promise<string | null> =>
    host()
      .fs.read({ label: READ, path: at(path) })
      .then(
        (file) => file.content ?? null,
        () => null
      )

  const walk = async (dir: string): Promise<string[]> => {
    const found: string[] = []

    for (const name of (await list(dir)) ?? []) {
      const path = `${dir}/${name}`
      if (GENERATED.test(path)) continue
      // A listing gives names alone. A name without a dot is a folder, or else a file.
      const inner = name.startsWith(".") ? [] : name.includes(".") ? [path] : await walk(path).catch(() => [path])

      found.push(...inner)
    }

    return found
  }

  /** Reads the folder, the Markdown in it, and `also`. */
  const load = async (also: readonly string[] = []): Promise<Files> => {
    if (!state.folder) {
      return { paths: [], texts: new Map() }
    }
    let top: readonly string[]

    try {
      top = (await list("")) ?? []
    } catch (err) {
      // A skill that is not written yet has no folder, which is no trouble.
      const place = state.folder.slice(0, state.folder.lastIndexOf("/"))
      const hasPlace = await host()
        .fs.read({ label: LIST, path: place, listDir: true })
        .then(
          ({ entries }) => !entries?.includes(nameOf(state.folder)),
          (reason: unknown) => /E_NOT_FOUND|no such|not exist/i.test(messageOf(reason))
        )

      await watch(place)

      return { paths: [], texts: new Map(), ...(hasPlace ? {} : { trouble: messageOf(err) }) }
    }
    const paths = top.includes(ROOT_FILE) ? [ROOT_FILE] : []

    for (const part of PARTS) {
      if (top.includes(part)) {
        paths.push(...(await walk(part)))
      }
    }
    const texts = new Map<string, string>()
    const take = async (path: string) => {
      const content = texts.has(path) ? null : await read(path)

      if (content !== null) {
        texts.set(path, content)
      }
    }

    for (const path of new Set([...paths.filter(isMarkdown), ...also.filter((path) => paths.includes(path))])) {
      await take(path)
    }
    // A structured line may lead to a file that lies beside SKILL.md.
    for (const path of mapSkill(nameOf(state.folder), paths, texts).unknown) {
      if (!path.includes("/") && top.includes(path)) {
        paths.push(path)
        await take(path)
      }
    }

    return { paths, texts }
  }

  const factOf = (proposal: Proposal, { paths, texts }: Files): ProposalFact => {
    const { id, file, why, note } = proposal
    const now = texts.get(file) ?? ""
    const base = { id, file, why, ...(note ? { note } : {}) }

    if (proposal.old === null) {
      return { ...base, does: "create", fits: !paths.includes(file), line: 1, removed: "", added: proposal.new ?? "" }
    }
    if (proposal.new === null) {
      return { ...base, does: "delete", fits: paths.includes(file), line: 1, removed: "", added: "" }
    }
    const fits = countOf(now, proposal.old) === 1

    return {
      ...base,
      does: "edit",
      fits,
      ...(fits
        ? changedLines(
            now,
            now.replace(proposal.old, () => proposal.new!)
          )
        : { line: 1, removed: proposal.old, added: proposal.new }),
    }
  }

  const factsOf = async (route: string): Promise<SkillFacts> => {
    const wanted = route.startsWith("/file/") ? route.slice("/file/".length) : ""
    const files = await load([wanted, ...state.proposals.map((one) => one.file)])
    const name = nameOf(state.folder)
    const map = mapSkill(name, files.paths, files.texts)

    const open = (): OpenFile => {
      const fact = map.files.find((file) => file.path === wanted)
      const content = files.texts.get(wanted)

      if (!fact || content === undefined) {
        return {
          path: wanted,
          shape: "freeform",
          missing: fact ? "this file cannot be shown as text" : `there is no ${wanted}`,
        }
      }

      return fact.shape === "structured"
        ? { path: wanted, shape: fact.shape, blocks: map.docs.get(wanted)!.blocks }
        : { path: wanted, shape: fact.shape, text: content }
    }

    return {
      folder: state.folder,
      name,
      description: map.docs.get(ROOT_FILE)?.meta?.description ?? "",
      files: map.files,
      checks: map.checks,
      cases: state.cases,
      notes: state.notes,
      proposals: state.proposals.map((one) => factOf(one, files)),
      declined: state.declined.map(({ id, file, why, because }) => ({ id, file, why, because })),
      ...(wanted ? { open: open() } : {}),
      ...(files.trouble ? { trouble: files.trouble } : {}),
    }
  }

  const offered = (facts: SkillFacts): ActionName[] => [
    ...(facts.files.length === 0 ? (["folder"] as const) : []),
    "case",
    "note",
    ...(facts.folder && !facts.trouble ? (["propose"] as const) : []),
    ...(facts.proposals.some((one) => one.fits) ? (["accept"] as const) : []),
    ...(facts.proposals.length > 0 ? (["decline"] as const) : []),
    ...(facts.cases.length + facts.notes.length + facts.proposals.length > 0 ? (["drop"] as const) : []),
  ]

  /** Checks everything about a call before it changes anything. */
  const perform = async (action: ActionName, payload: unknown, facts: SkillFacts): Promise<ActResult> => {
    const given =
      typeof payload === "object" && payload !== null && !Array.isArray(payload)
        ? (payload as Readonly<Record<string, unknown>>)
        : {}
    const params: Readonly<Record<string, ActionParam>> = ACTIONS[action].params
    const gaps = Object.keys(given).flatMap((key) =>
      key in params ? [] : [`${key}= is unknown (it takes ${Object.keys(params).join(", ")})`]
    )
    const refusal = (): ActResult => ({ ok: false, status: 422, reason: `${action}: ${gaps.join("; ")}` })

    /** A text param. Null when it is not given. */
    const say = (key: string): string | null => {
      const value = given[key]
      const isText = typeof value === "string" || typeof value === "number"

      if (value !== undefined && !isText) {
        gaps.push(`${key}= must be text`)
      } else if (params[key]?.required && !String(value ?? "").trim()) {
        gaps.push(`${key}= is missing: ${params[key].description}`)
      }

      return isText ? String(value) : null
    }
    const flag = (key: string): boolean => {
      const value = given[key]

      if (value !== undefined && typeof value !== "boolean" && value !== "true" && value !== "false") {
        gaps.push(`${key}= must be true or false`)
      } else if (value === undefined && params[key]?.required) {
        gaps.push(`${key}= is missing: ${params[key].description}`)
      }

      return value === true || value === "true"
    }
    const pick = <T extends { readonly id: string }>(key: string, from: readonly T[], what: string): T | undefined => {
      const id = say(key)
      const one = from.find((each) => each.id === id)

      if (id?.trim() && !one) {
        gaps.push(`there is no ${what} ${id} (${from.map((each) => each.id).join(", ") || "none is open"})`)
      }

      return one
    }

    switch (action) {
      case "folder": {
        const path = (say("path") ?? "").replace(/^\.\//, "").replace(/\/+$/, "")

        if (path && !FOLDER.test(path)) {
          gaps.push(
            `path= must be ${PLACES.map((place) => `${place}/<name>`).join(" or ")}, with a name of lowercase letters, digits and single hyphens`
          )
        }
        if (gaps.length > 0) {
          return refusal()
        }
        state = { ...state, folder: path }

        return { ok: true, summary: `this session is about ${path}` }
      }

      case "case": {
        const ask = say("ask")?.trim() ?? ""
        const fires = flag("fires")

        if (state.cases.some((one) => one.ask === ask)) {
          gaps.push("this request is kept already: drop it first to change it")
        }
        if (gaps.length > 0) {
          return refusal()
        }
        const id = `c${state.next}`

        state = { ...state, cases: [...state.cases, { id, ask, fires }], next: state.next + 1 }

        return { ok: true, summary: `kept ${id}` }
      }

      case "note": {
        const words = say("text")?.trim() ?? ""

        if (gaps.length > 0) {
          return refusal()
        }
        const id = `n${state.next}`

        state = { ...state, notes: [...state.notes, { id, text: words }], next: state.next + 1 }

        return { ok: true, summary: `kept ${id}` }
      }

      case "propose": {
        const file = (say("file") ?? "").replace(/^\.\//, "")
        const why = say("why")?.trim() ?? ""
        const old = say("old")
        const next = say("new")
        const isDelete = flag("delete")
        const note = given.note === undefined ? undefined : pick("note", state.notes, "note")
        const isKnown = facts.files.some((one) => one.path === file)

        if (GENERATED.test(file)) {
          gaps.push("file= points to a generated bundle. Edit the baba source instead.")
        } else if (
          file &&
          !isKnown &&
          (!FILE.test(file) || file.split("/").some((part) => part === "" || part.startsWith(".")))
        ) {
          gaps.push(`file= must be SKILL.md, or a path in ${PARTS.map((part) => `${part}/`).join(", ")}`)
        } else if (isDelete) {
          if (old !== null || next !== null) {
            gaps.push("delete=true takes no old= and no new=")
          }
          if (!isKnown) {
            gaps.push(`there is no ${file} to delete`)
          }
        } else if (next === null) {
          gaps.push("new= is missing: the text to put there")
        } else if (!old) {
          if (isKnown) {
            gaps.push(`${file} is there already: pass the text to replace as old=`)
          }
          if (!next.trim()) {
            gaps.push("a new file needs text in new=")
          }
        } else if (!isKnown) {
          gaps.push(`there is no ${file}: leave out old= to propose it as a new file`)
        } else {
          const count = countOf((await read(file)) ?? "", old)

          if (count !== 1) {
            gaps.push(
              count === 0
                ? `${file} does not hold the text in old=`
                : `${file} holds the text in old= ${count} times: take in more around it`
            )
          }
          if (old === next) {
            gaps.push("old= and new= are the same")
          }
        }
        if (gaps.length > 0) {
          return refusal()
        }
        const id = `p${state.next}`
        const proposal: Proposal = {
          id,
          file,
          old: isDelete ? "" : old || null,
          new: isDelete ? null : next,
          why,
          ...(note ? { note: note.id } : {}),
        }

        state = { ...state, proposals: [...state.proposals, proposal], next: state.next + 1 }

        return { ok: true, summary: `${id} waits for the person` }
      }

      case "accept": {
        const fact = pick("id", facts.proposals, "proposal")

        if (fact && !fact.fits) {
          gaps.push(`${fact.file} has changed since ${fact.id} was made, so it no longer fits: propose it again`)
        }
        if (gaps.length > 0 || !fact) {
          return refusal()
        }
        const proposal = state.proposals.find((one) => one.id === fact.id)!

        try {
          if (proposal.new === null) {
            await host().fs.write({ label: WRITE, path: at(proposal.file), remove: true })
          } else {
            const now = proposal.old === null ? null : await read(proposal.file)
            const content = now === null ? proposal.new : now.replace(proposal.old!, () => proposal.new!)

            await host().fs.write({
              label: WRITE,
              path: at(proposal.file),
              content: content.endsWith("\n") ? content : `${content}\n`,
            })
          }
        } catch (err) {
          return { ok: false, status: 422, reason: `accept: ${proposal.file} could not be written: ${messageOf(err)}` }
        }
        state = {
          ...state,
          proposals: state.proposals.filter((one) => one !== proposal),
          // The note is answered, unless another proposal still answers it.
          notes: state.notes.filter(
            (one) =>
              one.id !== proposal.note || state.proposals.some((other) => other !== proposal && other.note === one.id)
          ),
        }

        return { ok: true, summary: `${proposal.id} is in ${proposal.file}` }
      }

      case "decline": {
        const proposal = pick("id", state.proposals, "proposal")
        const because = say("because")?.trim() ?? ""

        if (gaps.length > 0 || !proposal) {
          return refusal()
        }
        state = {
          ...state,
          proposals: state.proposals.filter((one) => one !== proposal),
          declined: [...state.declined, { ...proposal, because }],
        }

        return { ok: true, summary: `turned down ${proposal.id}` }
      }

      case "drop": {
        const one = pick("id", [...state.cases, ...state.notes, ...state.proposals], "case, note or proposal")

        if (one && state.proposals.some((proposal) => proposal.note === one.id)) {
          gaps.push(`a proposal answers ${one.id}: drop or decide that first`)
        }
        if (gaps.length > 0 || !one) {
          return refusal()
        }
        const others = <T extends { readonly id: string }>(all: readonly T[]): T[] =>
          all.filter((each) => each.id !== one.id)

        state = { ...state, cases: others(state.cases), notes: others(state.notes), proposals: others(state.proposals) }

        return { ok: true, summary: `dropped ${one.id}` }
      }
    }
  }

  return {
    schemas: SCHEMAS,
    about: {
      name: "skill-writer",
      description:
        "Write one skill and keep it good: its files, when it starts, what went wrong, and changes to decide on",
      source: "github:alanremarc/babavoss/skills/skill-writer",
      version: "1.0.0",
      paths: { read: PLACES, write: PLACES, watch: PLACES },
      calls: [
        { call: "host.fs.read", label: LIST },
        { call: "host.fs.read", label: READ },
        { call: "host.fs.write", label: WRITE },
        { call: "host.fs.watch", label: WATCH },
      ],
    },
    boot(found) {
      state = found ? adopt(found) : EMPTY
      watched = new Set()
    },
    async view(route) {
      const facts = await factsOf(route)

      return {
        route,
        title: facts.name || "New skill",
        facts: facts as unknown as Record<string, unknown>,
        actions: offered(facts).map((name) => ({ name, ...ACTIONS[name] })),
        links: route === "/" ? facts.files.map((file) => routeOf(file.path)) : ["/"],
      }
    },
    text: (view) => tellSkill(skillFacts(view.facts)),
    async act(action, payload, context) {
      const facts = await factsOf(context?.route ?? "/")
      const names = offered(facts)
      const name = names.find((one) => one === action)

      return name
        ? perform(name, payload, facts)
        : { ok: false, status: 422, reason: `"${action}" cannot be done now. What can: ${names.join(", ")}` }
    },
    dump: () => state,
  }
}

// Boot: the saved state once every part of it holds

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isText = (value: unknown): value is string => typeof value === "string"

/** Takes the saved state, or throws with everything that is wrong with it. A throw leaves what is saved as it is. */
function adopt(found: BabavossFound): State {
  if (!(SCHEMAS as readonly string[]).includes(found.schema)) {
    throw new Error(
      `skill-writer reads ${SCHEMAS.join(", ")}, and the saved state is ${found.schema || "without a schema"}`
    )
  }
  const saved = isRecord(found.state) ? found.state : {}
  const gaps: string[] = []
  const isProposal = (one: Readonly<Record<string, unknown>>): boolean =>
    isText(one.file) &&
    isText(one.why) &&
    (one.old === null || isText(one.old)) &&
    (one.new === null || isText(one.new)) &&
    (one.note === undefined || isText(one.note))
  const list = (
    key: string,
    letter: string,
    holds: (one: Readonly<Record<string, unknown>>) => boolean
  ): readonly unknown[] => {
    const value = saved[key]

    if (!Array.isArray(value)) {
      gaps.push(`${key} is not a list`)

      return []
    }
    value.forEach((one, i) => {
      if (!isRecord(one) || !isText(one.id) || !new RegExp(`^${letter}[1-9]\\d*$`).test(one.id) || !holds(one)) {
        gaps.push(`${key}[${i}] is not whole`)
      } else if (Number(one.id.slice(1)) >= Number(saved.next)) {
        gaps.push(`next is not above ${one.id}`)
      }
    })

    return value
  }
  const cases = list("cases", "c", (one) => isText(one.ask) && typeof one.fires === "boolean")
  const notes = list("notes", "n", (one) => isText(one.text))
  const proposals = list("proposals", "p", isProposal)
  const declined = list("declined", "p", (one) => isProposal(one) && isText(one.because))

  if (!isText(saved.folder) || (saved.folder && !FOLDER.test(saved.folder))) {
    gaps.push("folder is not a skill's folder")
  }
  if (!Number.isInteger(saved.next)) {
    gaps.push("next is not a number")
  }
  if (gaps.length > 0) {
    throw new Error(`this state is not a skill-writer's: ${gaps.join("; ")}`)
  }

  return { folder: String(saved.folder), cases, notes, proposals, declined, next: Number(saved.next) } as State
}

if (typeof window !== "undefined") {
  window.__babavossProgram = createSkillWriterProgram()
}
