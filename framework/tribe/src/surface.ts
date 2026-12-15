// The shell: the root surface of a Baba Voss session. Holds discovered skill surfaces, listed in the person's order (saved
// for the project, as arrange leaves it) and after those in the fixed order (project first, then global, alphabetical
// within each), and their open tabs, one a surface, each at /NAME; prefixes tab view paths and notices under the tab's
// address, isolates surface errors per tab, and offers open, open_path, close, show and arrange at /. Keeps the session's members and
// their mail: root enlists, wakes and retires them at /members, and a member reads its desk and rests at /members/NAME.
// Keeps the decisions put to the person: root raises one at /members, and each stands at /members/decisions/N.
import { action, isPerson, revealed, surface, view, type AnySurface, type Call, type Json, type Notice, type Surface, type Update, type View } from "../../core/index.ts"
import { offers, type Offer, type Offered } from "../../runtime/present/present.ts"
import * as decided from "./decisions.ts"
import * as roster from "./members.ts"

export type Tab = { n: number; surface: string; model: unknown; broken?: string; opened?: number; by?: string }
export type Closed = { n: number; surface: string; by: "person" | "agent"; title?: string; opened?: number; closed?: number }
export type Pointed = { at: string; n: number }
export type ShellModel = { tabs: Tab[]; next: number; pointed?: Pointed; closed?: Closed[]; members: roster.Member[]; messages: roster.Message[]; decisions: decided.Decision[] }
export type ShellEvent = { kind: "tab"; n: number; event: { kind: string } }
export type ShellCommand = { n: number; surface: string; command: unknown }

/** Hook allowing the shell to discover newly added skills or mount ad-hoc surfaces by path into the running supervisor. */
export type SurfaceLifecycle = {
  mount?: (targetPath: string) => { name: string; surface: AnySurface }
  resolve?: (name: string) => { surface: AnySurface; global?: boolean } | undefined
}

export type ShellOptions = {
  title?: string
  /** Northern agent name for this session, surfaced at `/` so the agent knows its own identity. */
  agent?: string
  /** The session's name as `baba join` takes it, said at /members so root can start its members. */
  session?: string
  broken?: Record<string, string>
  lifecycle?: SurfaceLifecycle
  /** Surfaces found in the person's own skill directories, listed after the project's. */
  global?: Iterable<string>
  /** The SKILL.md that teaches a surface, as its agent would open it; each open tab's row names it. */
  skillOf?: (name: string) => string | undefined
  /** The project's saved order of surfaces by name, read as it now stands (another session may have saved it), and where arrange saves a new one. */
  order?: { saved: () => string[]; save: (names: string[]) => void }
  /**
   * What a surface's views are made of beyond its tab's model, as a value that changes whenever they may read otherwise, as
   * a process-isolated surface's kept views do; undefined for a surface whose views are its model's alone. Where a surface
   * has one, what a tab of it says at / is made once for each stamp and kept.
   */
  stamp?: (surface: string) => unknown
}

export const EMPTY = "no skill surfaces discovered yet; scaffold one with `baba new NAME` or open any surface path with `baba open PATH`"
export const PATHS = ["members", "settings"]
const REMEMBERED = 20
/** How many paths of one tab have their views kept, for each version of the tab. */
const KEPT_PATHS = 32

const NAMED = /^\/([a-z][a-z0-9-]*)(\/.*)?$/
const rest = (tail: string | undefined) => (tail && tail !== "/" ? tail.replace(/\/$/, "") : "/")

/** The tab a path names by its surface's name, and the path within it; undefined for shell paths. */
export const addressed = (path: string): { name: string; path: string } | undefined => {
  const m = NAMED.exec(path)

  return m && !PATHS.includes(m[1]!) ? { name: m[1]!, path: rest(m[2]) } : undefined
}

/** Where a tab stands: /NAME, its surface's name. */
export const addressOf = (tab: { surface: string }) => `/${tab.surface}`

const isClosed = (c: unknown): c is Closed => {
  const x = c as Partial<Closed> | null

  return !!x && typeof x.n === "number" && typeof x.surface === "string" && (x.by === "person" || x.by === "agent")
}
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const isHandle = (value: Json | undefined) => !!value && typeof value === "object" && !Array.isArray(value) && value.kind === "handle"

/** Prefixes every `at` path inside a view below `address`. */
export function whole<V extends Json | undefined>(value: V, address: string): V {
  if (Array.isArray(value)) return value.map((v) => whole(v, address)) as V
  if (!value || typeof value !== "object" || isHandle(value)) return value

  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, k === "at" && typeof v === "string" && v.startsWith("/") ? address + (v === "/" ? "" : v) : whole(v, address)])
  ) as V
}

type Row = { [key: string]: Json | undefined }
const isRow = (v: Json | undefined): v is Row => !!v && typeof v === "object" && !Array.isArray(v) && !isHandle(v)
const isScalar = (v: Json | undefined) => v === null || (v !== undefined && typeof v !== "object")

function placed(value: Json | undefined, out: Row[][] = []): Row[][] {
  if (Array.isArray(value)) {
    if (value.length && value.every((v) => isRow(v) && typeof v.at === "string" && v.at.startsWith("/"))) out.push(value as Row[])
    for (const v of value) placed(v, out)
  } else if (isRow(value)) for (const v of Object.values(value)) placed(v, out)

  return out
}

const template = (row: Row, column: string) => {
  const segments = String(row.at).split("/")
  const i = segments.lastIndexOf(String(row[column]))

  return i > 0 && isScalar(row[column]) ? segments.map((s, j) => (j === i ? column.toUpperCase() : s)).join("/") : undefined
}

/** Summarizes identical row-level actions into one parameterized pattern (e.g. `/items/N ACTION n=N`). */
export function patterned(rows: Row[], offersAt: (path: string) => Offer[]): { at: string; offers: Offer[] } | undefined {
  if (rows.length < 2) return undefined

  const column = Object.keys(rows[0]!).find((c) => c !== "at" && template(rows[0]!, c) !== undefined && rows.every((r) => template(r, c) === template(rows[0]!, c)))

  if (!column) return undefined

  const at = template(rows[0]!, column)!
  const found = new Map<string, Offer | false>()

  for (const row of rows) {
    for (const o of offersAt(String(row.at))) {
      const fixed = Object.entries(o.fixed).map(([k, v]) => {
        const named = [column, ...Object.keys(row).filter((c) => c !== column && c !== "at")].find((c) => isScalar(row[c]) && JSON.stringify(row[c]) === v)

        return named && ([k, named.toUpperCase()] as const)
      })
      const said = String(row[column])
      const general: Offer | false = fixed.every(Boolean) && {
        ...o,
        fixed: Object.fromEntries(fixed as (readonly [string, string])[]),
        description: said.length > 1 ? o.description.split(said).join(column.toUpperCase()) : o.description,
      }
      const known = found.get(o.name)

      if (known === undefined) found.set(o.name, general)
      else if (known && (!general || JSON.stringify(known) !== JSON.stringify(general))) found.set(o.name, false)
    }
  }

  const kept = [...found.values()].filter((o): o is Offer => !!o)

  return kept.length ? { at, offers: kept } : undefined
}

function facts(value: Json | undefined): Json | undefined {
  if (Array.isArray(value)) return value.map((v) => facts(v) ?? null)
  if (!value || typeof value !== "object") return value

  return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => (isHandle(v) ? [] : [[k, facts(v)]])))
}

const timed = (before: ShellModel, after: ShellModel, when: number): ShellModel => {
  const fresh = after.tabs.some((t) => t.opened === undefined && !before.tabs.some((b) => b.n === t.n))
  const was = before.closed ?? []
  const shut = (after.closed ?? []).some((c) => !was.includes(c))

  if (!fresh && !shut) return after

  return {
    ...after,
    tabs: after.tabs.map((t) => (t.opened !== undefined || before.tabs.some((b) => b.n === t.n) ? t : { ...t, opened: when })),
    ...(after.closed && {
      closed: after.closed.map((c) => {
        if (was.includes(c)) return c

        const opened = before.tabs.find((t) => t.n === c.n)?.opened

        return { ...c, closed: when, ...(opened !== undefined && { opened }) }
      }),
    }),
  }
}

/** Surface names with those in `saved` first, in its order, and the rest after: the project's, then the `globals`, alphabetical within each. */
export function arranged(names: readonly string[], saved: readonly string[], globals: ReadonlySet<string>): string[] {
  const first = saved.filter((name, i) => names.includes(name) && saved.indexOf(name) === i)
  const rest = names.filter((name) => !first.includes(name)).sort((a, b) => Number(globals.has(a)) - Number(globals.has(b)) || a.localeCompare(b))

  return [...first, ...rest]
}

/** The session shell surface over discovered `surfaces`. */
export function shell(surfaces: Record<string, AnySurface>, options: ShellOptions = {}): Surface<ShellModel, ShellEvent, ShellCommand> {
  const title = options.title ?? "baba"
  const agentName = options.agent
  const lifecycle = options.lifecycle
  const globals = new Set(options.global ?? [])
  const held = new Map(Object.entries(surfaces).filter(([name]) => !PATHS.includes(name)))
  const unloaded = new Map(Object.entries(options.broken ?? {}).filter(([name]) => !held.has(name)))
  const unloadable = (name: string) => `the ${name} surface does not load (${unloaded.get(name)}); fix its code, and it is loaded again`

  for (const name of [...held.keys(), ...unloaded.keys()]) {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`A surface's name is lowercase kebab-case: ${name}`)
  }

  const tabAt = (model: ShellModel, place: { name: string }) => model.tabs.find((t) => t.surface === place.name)
  const saved = () => options.order?.saved() ?? []
  // The saved order first, then the rest in the fixed order: the project's first, then the person's own, alphabetical within each.
  const listed = (names: Iterable<string>) => arranged([...names], saved(), globals)
  const skillAt = (name: string) => options.skillOf?.(name)
  // Who opened a tab, as an agent reads it: the person, root, or a member by name.
  const whoOf = (actor: string) => (isPerson(actor) ? "the person" : actor.startsWith("member:") ? actor.slice("member:".length) : "root")
  const pointing = (model: ShellModel, at: string): Pointed => ({ at, n: (model.pointed?.n ?? 0) + 1 })

  const attempt = <T>(tab: Tab, fn: (s: AnySurface) => T): { ok: T } | undefined => {
    if (tab.broken !== undefined) return undefined
    try {
      return { ok: fn(held.get(tab.surface)!) }
    } catch {
      return undefined
    }
  }

  const unrestored = (tab: Tab, error: unknown) =>
    `tab ${tab.n} is broken: its ${tab.surface} surface cannot restore the state the tab keeps (${message(error)}); ` +
    "close the tab to drop it, or fix the surface's restore to read it"

  const unshown = (tab: Tab, error: unknown): string => {
    const s = held.get(tab.surface)!

    try {
      s.view(s.init(), "/")
    } catch {
      return `tab ${tab.n} is broken: its ${tab.surface} surface fails in its own code (${message(error)}); fix the surface's code`
    }

    return `tab ${tab.n} is broken: its ${tab.surface} surface fails on the state the tab keeps (${message(error)}); close the tab to drop it, or fix the surface's code`
  }

  const shown = (tab: Tab, path: string, actor?: string): { ok: View | undefined } | { broken: string } => {
    if (tab.broken !== undefined) return { broken: tab.broken }

    const s = held.get(tab.surface)!
    let home: View | undefined

    try {
      home = s.view(tab.model, "/", actor)
    } catch (error) {
      return { broken: unshown(tab, error) }
    }
    if (path === "/") return { ok: home }
    try {
      return { ok: s.view(tab.model, path, actor) }
    } catch (error) {
      return { broken: `${addressOf(tab)}${path} cannot be shown: its ${tab.surface} surface fails there (${message(error)})` }
    }
  }

  const gone = (model: ShellModel, path: string): string | undefined => {
    const place = addressed(path)

    if (!place || tabAt(model, place)) return undefined

    const name = place.name
    const was = [...(model.closed ?? [])].reverse().find((c) => c.surface === name)

    if (!held.has(name) && !unloaded.has(name)) return undefined

    const what = !was ? `/${name} is not open` : `/${name} was closed by the ${was.by}`

    if (unloaded.has(name)) return `${what}; ${unloadable(name)}`

    return `${what}: open it with open surface=${name} at /`
  }

  // A surface has one tab: opening it again focuses that tab, and an agent's open brings it to the front.
  const opening = (model: ShellModel, name: string, s: AnySurface, actor: string): Update<ShellModel, ShellCommand> => {
    const byAgent = !isPerson(actor)

    const existing = model.tabs.find((t) => t.surface === name)

    if (existing) return { model: { ...model, ...(byAgent && { pointed: pointing(model, `/${name}`) }) } }
    try {
      const tab: Tab = { n: model.next, surface: name, model: s.init(), by: actor }

      s.view(tab.model, "/")

      const commands = (s.start?.(tab.model) ?? []).map((command: unknown) => ({ n: tab.n, surface: name, command }))

      return {
        model: { ...model, tabs: [...model.tabs, tab], next: model.next + 1, ...(byAgent && { pointed: pointing(model, `/${name}`) }) },
        commands,
      }
    } catch (error) {
      return { refused: `no ${name} tab is opened: its surface fails as it opens (${message(error)}); fix the surface's code` }
    }
  }

  const open = action({
    name: "open",
    description: "open a surface tab (or bring it to the front if already open)",
    subject: { surface: "string" },
    inputs: {},
    update(model: ShellModel, { surface: name }, call): Update<ShellModel, ShellCommand> {
      let s = held.get(name)

      if (!s && !unloaded.has(name) && lifecycle?.resolve) {
        const discovered = lifecycle.resolve(name)

        if (discovered) {
          held.set(name, discovered.surface)
          heldNow += 1
          if (discovered.global) globals.add(name)
          s = discovered.surface
        }
      }
      if (unloaded.has(name)) return { refused: `no ${name} tab is opened: ${unloadable(name)}` }
      if (!s) return { refused: `no surface ${name}` }

      return opening(model, name, s, call.actor)
    },
  })

  const close = action({
    name: "close",
    description: "close this tab: its surface stops, and opening it again starts it afresh",
    subject: { n: "number" },
    inputs: {},
    update(model: ShellModel, { n }, call): Update<ShellModel, ShellCommand> {
      const tab = model.tabs.find((t) => t.n === n)
      const by = isPerson(call.actor) ? ("person" as const) : ("agent" as const)
      const title = tab && attempt(tab, (s) => s.view(tab.model, "/")?.title)?.ok
      const was: Closed | undefined = tab && { n, surface: tab.surface, by, ...(typeof title === "string" && { title }) }
      const closed = was ? [...(model.closed ?? []), was] : model.closed

      return { model: { ...model, tabs: model.tabs.filter((t) => t.n !== n), ...(closed && { closed: closed.slice(-REMEMBERED) }) } }
    },
  })

  const show = action({
    name: "show",
    description: "brings a tab or path inside it to the front of the person's page",
    subject: {},
    inputs: { at: { type: "string", kind: "path" } },
    update(model: ShellModel, { at }, call): Update<ShellModel, ShellCommand> {
      const place = addressed(at)

      if (!place) return { refused: `${at} is not in a tab: show a tab's address, /NAME, or a path below it` }

      const tab = tabAt(model, place)

      if (!tab) return { refused: gone(model, at) ?? `nothing at ${at}` }

      // Read as its caller reads it: a skill surface's path is fetched for the caller just before (door.ts), and kept under its name.
      const seen = shown(tab, place.path, call.actor)

      if ("broken" in seen) return { refused: seen.broken }
      if (!seen.ok) return { refused: `nothing at ${at}: the ${tab.surface} surface has no such path` }

      return { model: { ...model, pointed: pointing(model, addressOf(tab) + (place.path === "/" ? "" : place.path)) } }
    },
  })

  const openPathAction = action({
    name: "open_path",
    description: "mount a surface package or skill directory by path and open it in a tab",
    subject: {},
    inputs: { path: { type: "string", kind: "path" } },
    update(model: ShellModel, { path }, call): Update<ShellModel, ShellCommand> {
      const target = path.trim()

      if (!target) return { refused: "path is required" }
      if (!lifecycle?.mount) return { refused: "mounting a surface by path is not configured for this shell" }

      let mounted: { name: string; surface: AnySurface }

      try {
        mounted = lifecycle.mount(target)
      } catch (error) {
        return { refused: `cannot open ${target}: ${message(error)}` }
      }

      const { name, surface: s } = mounted

      held.set(name, s)
      heldNow += 1
      globals.delete(name)
      unloaded.delete(name)

      return opening(model, name, s, call.actor)
    },
  })

  const arrange = action({
    name: "arrange",
    description: "set the order of the surfaces, saved for the project: names, first to last, separated by spaces; those not named keep their order after them",
    subject: {},
    inputs: { order: "string" },
    update(model: ShellModel, { order }): Update<ShellModel, ShellCommand> {
      const known = [...held.keys(), ...unloaded.keys()]
      const names = [...new Set(order.split(/[\s,]+/).filter(Boolean))]
      const unknown = names.filter((name) => !known.includes(name))

      if (!names.length) return { refused: "name the surfaces in the order they go, first to last, as listed at /" }
      if (unknown.length) return { refused: `no surface ${unknown.join(", ")}: arrange names surfaces listed at /` }
      // Those not named keep their order after the named; a saved name not here now, as one uninstalled for a while, keeps its place last.
      options.order?.save([...names, ...listed(known).filter((name) => !names.includes(name)), ...saved().filter((name) => !known.includes(name))])

      return { model: { ...model } }
    },
  })

  const ruled = (model: ShellModel, result: roster.Roster | { refused: string }): Update<ShellModel, ShellCommand> =>
    "refused" in result ? result : { model: { ...model, members: result.members, messages: result.messages } }
  const deskName = (path: string) => /^\/members\/([^/]+)$/.exec(path)?.[1] ?? ""
  const settled = (model: ShellModel, result: decided.Decision[] | { refused: string }): Update<ShellModel, ShellCommand> =>
    "refused" in result ? result : { model: { ...model, decisions: result } }

  const enlist = action({
    name: "enlist",
    description:
      "put a member on as working, or set one who is here to work again: its name, which says who it is in a word or two; its framing, the identity it holds: who it is, why it is there and what its bias is; its task (what to produce, where it goes, when it is done); and the model that runs it; then start it, to run `baba join SESSION NAME` and read its desk",
    subject: {},
    inputs: { name: "string", framing: "string", task: "string", model: "string" },
    update: (model: ShellModel, input, call) => ruled(model, roster.enlist(model, input, call.actor, call.t ?? 0)),
  })

  const retire = action({
    name: "retire",
    description: "take a member off; what it said stays",
    subject: {},
    inputs: { name: "string" },
    update: (model: ShellModel, { name }, call) => ruled(model, roster.retire(model, name, call.actor)),
  })

  const say = action({
    name: "say",
    description: "say something to one member by name, to root, or to all; it is at their desk, and ends their wait",
    subject: {},
    inputs: { to: "string", text: "string" },
    update: (model: ShellModel, { to, text }, call) => ruled(model, roster.say(model, to, text, call.actor, call.t ?? 0)),
  })

  const wake = action({
    name: "wake",
    description: "root resumes a member, and says why: the why is mailed to it, and it stands as working again; then resume it through the harness",
    subject: {},
    inputs: { name: "string", why: "string" },
    update: (model: ShellModel, { name, why }, call) => ruled(model, roster.wake(model, name, why, call.actor, call.t ?? 0)),
  })

  const rest = action({
    name: "rest",
    description:
      "say how this member stands before it stops: done, or waiting with on=NAME (else on= empty); note is its result or what it needs, in a few lines; heard is the number of the last message it read (this desk's latest). A member rests itself; root rests one that stopped without resting, as stopped or done",
    subject: {},
    inputs: { state: { type: "string", choices: roster.RESTS }, on: "string", note: "string", heard: "number" },
    update: (model: ShellModel, input, call) => ruled(model, roster.rest(model, deskName(call.path), input, call.actor, call.t ?? 0)),
  })

  const raise = action({
    name: "raise",
    description: `put a decision to the person: a question of at most ${decided.MAX_QUESTION} characters, what it blocks in a few words, and two to four options (a label, then lines of \`+ gain\` and \`- cost\`, a blank line between options); recommend is the number of the option root would pick, 0 for none. Then give each option an exhibit, at the decision`,
    subject: {},
    inputs: { question: "string", blocks: "string", options: "string", recommend: "number" },
    update: (model: ShellModel, input, call): Update<ShellModel, ShellCommand> => {
      const result = decided.raise(model.decisions, input, call.actor, call.t ?? 0)

      if ("refused" in result) return result

      return {
        model: { ...model, decisions: result.decisions },
        notices: [{ text: `A decision for you: ${result.raised.question}`, at: decided.decisionAt(result.raised.n), highlight: true as const }],
      }
    },
  })

  const exhibit = action({
    name: "exhibit",
    description: ({ n }) =>
      `show an option of decision ${n} to the person: kind svg (a drawing), html (a mockup or demo, a page of its own), or link (the address of something running); body is its text, as body=@./FILE; a drawing or a piece of a page may colour itself with var(--fg), --muted, --line, --ok, --warn, --bad and --accent, which follow the person's theme. It replaces the option's exhibit`,
    subject: { n: "number" },
    inputs: { option: "number", kind: { type: "string", choices: decided.KINDS }, body: "string" },
    update: (model: ShellModel, { n, ...input }, call) => settled(model, decided.exhibit(model.decisions, n, input, call.actor)),
  })

  const stand = action({
    name: "stand",
    description: ({ n }) =>
      `a member's own word on decision ${n}, in a line the person reads as written: the option it backs, or option=0 where it backs none, and why in at most ${decided.MAX_STANCE} characters. It replaces the member's earlier word`,
    subject: { n: "number" },
    inputs: { option: "number", text: "string" },
    update: (model: ShellModel, { n, ...input }, call) => settled(model, decided.stand(model.decisions, model, n, input, call.actor)),
  })

  const pick = action({
    name: "pick",
    description: ({ n }) => `the person's judgement on decision ${n}: the option picked; picking again changes it until root closes the decision`,
    subject: { n: "number" },
    inputs: { option: "number" },
    update: (model: ShellModel, { n, option }, call) => settled(model, decided.pick(model.decisions, n, option, call.actor)),
  })

  const closeDecision = action({
    name: "close",
    description: ({ n }) => `close decision ${n}: root has acted on the person's pick, or the decision is no longer needed`,
    subject: { n: "number" },
    inputs: {},
    update: (model: ShellModel, { n }, call) => settled(model, decided.close(model.decisions, n, call.actor)),
  })

  const counted = (model: ShellModel) => {
    const n = model.members.filter((member) => member.name !== roster.ROOT).length
    const waits = decided.unpicked(model.decisions).length
    const members = n ? `${n} besides root: read /members` : "none yet: root enlists them at /members"

    return waits ? `${members}; ${waits} decision${waits === 1 ? "" : "s"} wait${waits === 1 ? "s" : ""} on the person` : members
  }

  // A decision's own actions stand in a view of their own: its close is not a tab's.
  const decisionPages = view([exhibit, stand, pick, closeDecision], {
    // Never read: pagesAt gives / to the desktop, and a view names its /.
    "/": () => ({}),
    "/members/decisions/:n": (model, { n }) => {
      const it = decided.decisionOf(model.decisions, Number(n))

      return (
        it && {
          ...decided.shown(it),
          ...(!it.closed && {
            exhibit: exhibit.bind({ n: it.n }),
            stand: stand.bind({ n: it.n }),
            pick: pick.bind({ n: it.n }),
            close: closeDecision.bind({ n: it.n }),
          }),
        }
      )
    },
    "/members/decisions/:n/exhibits/:k": (model, { n, k }) => decided.decisionOf(model.decisions, Number(n))?.options[Number(k) - 1]?.exhibit,
  })

  const desktop = view([open, close, show, arrange, openPathAction, enlist, retire, say, wake, rest, raise], {
    "/members": (model) => ({
      ...(options.session && { session: options.session }),
      how: "Root enlists each member with an identity, written as its framing (who it is, why it is there, what its bias is), and a task, then starts it to run `baba join SESSION NAME` and read its desk at /members/NAME. If you are root and do not remember these members: `needs` lists who needs you and why. Wake each with the why and resume it through your harness, or rest it as done at its desk. A member shown working that your harness does not show running has stopped: rest it as stopped at its desk. What is the person's to judge root raises as a decision; once the person picks, it shows under `needs` as person: act on the pick, then close the decision.",
      members: model.members.map((member) => roster.row(model, member)),
      needs: [...roster.waiting(model), ...decided.picks(model.decisions)],
      mail: roster.toRoot(model),
      decisions: decided.open(model.decisions).map(decided.brief),
      earlier: decided.earlier(model.decisions),
      enlist: enlist.bind({}),
      retire: retire.bind({}),
      wake: wake.bind({}),
      say: say.bind({}),
      raise: raise.bind({}),
    }),
    // The page's read, never offered to an agent: the mail to a member and by it, for its inbox and outbox on its page.
    "/members/:name/mail": (model, { name }) => (roster.find(model, name ?? "") ? { messages: roster.mailOf(model, name ?? "") } : undefined),
    "/members/:name": (model, { name }) => {
      const member = roster.find(model, name ?? "")

      if (member?.name === roster.ROOT) {
        return { ...roster.row(model, member), framing: member.framing, task: member.task, how: "Root's row. Mail to root, and who needs root, are at /members." }
      }

      return (
        member && {
          ...roster.desk(model, member),
          decisions: decided.open(model.decisions).map(decided.brief),
          how: "Hold to your framing: it is who you are here. The others' names and framings say who they are and what their bias is: weigh what they say by that. Read this desk before each step that writes: mail shows here. Where an open decision touches your framing, stand on it at its path: the person reads your line as written. Before you stop, rest here with heard=latest.",
          say: say.bind({}),
          rest: rest.bind({}),
        }
      )
    },
    "/": (model) => ({
      title,
      ...(agentName && { agent: agentName }),
      members: counted(model),
      ...(!held.size && !unloaded.size && { empty: EMPTY }),
      surfaces: listed([...held.keys(), ...unloaded.keys()]).map((name) => {
        const s = held.get(name)

        return s ? { name, description: s.description, open: open.bind({ surface: name }) } : { name, broken: unloadable(name) }
      }),
      tabs: model.tabs.map((tab) => ({
        at: addressOf(tab),
        n: tab.n,
        surface: tab.surface,
        ...(tab.by && { by: whoOf(tab.by) }),
        ...(skillAt(tab.surface) && { skill: skillAt(tab.surface) }),
        close: close.bind({ n: tab.n }),
      })),
      ...(model.tabs.length > 0 && { show: show.bind({}) }),
      ...(held.size + unloaded.size > 1 && { arrange: arrange.bind({}) }),
      ...(lifecycle?.mount && { open_path: openPathAction.bind({}) }),
      ...(model.pointed && { pointed: model.pointed }),
    }),
  })

  const pagesAt = (path: string) => (path.startsWith("/members/decisions/") ? decisionPages : desktop)

  // Each change to which surfaces are held or cannot load, counted: the view of / is made again once this moves.
  let heldNow = 0
  // The view of / for each actor, with what it was made of: the model, the saved order, each tab's skill and its surface's stamp.
  const roots = new Map<string | undefined, { model: ShellModel; order: string[]; held: number; made: string; view: View }>()

  /**
   * The view of /, made again only where what it is made of moved: the model, the saved order, the surfaces held, and each
   * tab's skill and stamp; where a tab's surface has no stamp, its views are its model's alone and only the model counts.
   */
  const rooted = (model: ShellModel, actor?: string): View | undefined => {
    const order = saved()
    const made = JSON.stringify(model.tabs.map((t) => [skillAt(t.surface) ?? null, options.stamp?.(t.surface) ?? null]))
    const kept = roots.get(actor)
    const stamped = model.tabs.every((t) => options.stamp?.(t.surface) !== undefined)

    if (stamped && kept && kept.model === model && kept.order === order && kept.held === heldNow && kept.made === made) return kept.view

    const view = rootOf(model, actor)

    if (view !== undefined) roots.set(actor, { model, order, held: heldNow, made, view })

    return view
  }

  const rootOf = (model: ShellModel, actor?: string): View | undefined => {
    const home = desktop.view(model, "/")

    if (!home) return home

    const person = actor !== undefined && isPerson(actor)
    const { title: rootTitle, ...all } = home
    const { show: _, ...rest } = all
    const rows = home.tabs as ({ at: string; n: number; surface: string } & Record<string, Json>)[]
    const tabs = rows.map((row) => ({ ...row, ...said(model.tabs.find((t) => t.n === row.n)!, actor) }))
    const surfacesList = person
      ? (home.surfaces as View[]).map((row) => {
          const icon = typeof row.name === "string" ? held.get(row.name)?.icon : undefined

          return icon ? { ...row, icon } : row
        })
      : home.surfaces
    const root = { title: rootTitle, ...(person ? rest : all), surfaces: surfacesList, tabs }

    return person ? revealed(root) : root
  }

  // The views of each tab at the paths read, for each actor, with what each was made of.
  const shownAt = new WeakMap<Tab, Map<string, { s: AnySurface | undefined; stamp: unknown; view: View | undefined }>>()

  const tabView = (tab: Tab, path: string, actor?: string): View | undefined => {
    const seen = shown(tab, path, actor)

    if ("broken" in seen) return { at: `${addressOf(tab)}${path === "/" ? "" : path}`, broken: seen.broken }

    return seen.ok === undefined ? undefined : revealed(whole(seen.ok, addressOf(tab)))
  }

  type Said = { title?: string; actions?: Offered[]; facts?: Json; broken?: string }
  // What each tab said at / for each actor, with what it was made of: the tab, its surface and the surface's stamp.
  const sayings = new WeakMap<Tab, Map<string | undefined, { s: AnySurface | undefined; stamp: unknown; said: Said }>>()
  const said = (tab: Tab, actor?: string): Said => {
    const stamp = options.stamp?.(tab.surface)

    if (stamp === undefined) return saying(tab, actor)

    const s = held.get(tab.surface)
    const byActor = sayings.get(tab) ?? new Map()
    const kept = byActor.get(actor)

    if (kept && kept.s === s && kept.stamp === stamp) return kept.said

    const fresh = saying(tab, actor)

    byActor.set(actor, { s, stamp, said: fresh })
    sayings.set(tab, byActor)

    return fresh
  }

  const saying = (tab: Tab, actor?: string): Said => {
    const seen = shown(tab, "/", actor)

    if ("broken" in seen) return { broken: seen.broken }

    const { title, ...rest } = seen.ok ?? {}
    const address = addressOf(tab)
    const at = (path: string) => {
      const there = path === "/" ? seen : attempt(tab, (s) => s.view(tab.model, path, actor))

      return there ? offers(there.ok) : []
    }
    const own = offers(rest)
    const rows = placed(revealed(rest)).flatMap((list) => {
      const p = patterned(list, at)

      return p ? [{ at: address + p.at, offers: p.offers }] : []
    })
    const actions: Offered[] = [...(own.length ? [{ at: address, offers: own }] : []), ...rows]

    return { ...(typeof title === "string" && { title }), ...(actions.length && { actions }), facts: facts(whole(rest, address)) }
  }

  const noticed = (tab: Tab, notice: Notice): Notice => {
    const { text, at, highlight } = typeof notice === "string" ? { text: notice, at: undefined, highlight: undefined } : notice
    const address = addressOf(tab)

    return {
      text,
      at: typeof at === "string" && at.startsWith("/") && at !== "/" ? address + at : address,
      from: tab.surface,
      ...(highlight === true && { highlight: true as const }),
    }
  }

  const wrapped = (tab: Tab, result: Update<unknown, unknown>, model: ShellModel): Update<ShellModel, ShellCommand> =>
    "refused" in result
      ? result
      : {
          model: { ...model, tabs: model.tabs.map((t) => (t.n === tab.n ? { ...t, model: result.model } : t)) },
          commands: (result.commands ?? []).map((command) => ({ n: tab.n, surface: tab.surface, command })),
          ...(result.notices?.length && { notices: result.notices.map((notice) => noticed(tab, notice)) }),
          ...(result.quiet && { quiet: true as const }),
        }

  const called = (tab: Tab, call: Call, model: ShellModel): Update<ShellModel, ShellCommand> => {
    const seen = shown(tab, call.path)

    if ("broken" in seen) return { refused: seen.broken }
    try {
      return wrapped(tab, held.get(tab.surface)!.update(tab.model, call), model)
    } catch (error) {
      return { refused: `tab ${tab.n} is unchanged: its ${tab.surface} surface fails on ${call.handle} (${message(error)}); fix the surface's code` }
    }
  }

  return surface<ShellModel, ShellEvent, ShellCommand>({
    description: "The session's skill surfaces, each opened as a tab",
    init: () => ({ tabs: [], next: 1, ...roster.alone(), decisions: [] }),
    restore(saved): ShellModel {
      const kept = saved as
        | { tabs?: { n: number; surface?: string; model: unknown; opened?: unknown; by?: unknown }[]; next?: number; closed?: unknown }
        | undefined
      const opened = (t: { opened?: unknown; by?: unknown }) => ({ ...(typeof t.opened === "number" && { opened: t.opened }), ...(typeof t.by === "string" && { by: t.by }) })

      if (!kept || !Array.isArray(kept.tabs) || typeof kept.next !== "number") throw new Error("saved shell state has no tabs and next number")

      // A surface has one tab: where an older shell kept several, the first stays.
      const seen = new Set<string>()
      const tabs = kept.tabs.flatMap((t): Tab[] => {
        const name = t.surface

        if (name !== undefined && seen.has(name)) return []
        if (name !== undefined) seen.add(name)
        const s = name === undefined ? undefined : held.get(name)

        if (name !== undefined && unloaded.has(name) && t.model !== undefined) {
          return [{ n: t.n, surface: name, model: t.model, broken: `tab ${t.n} is broken: ${unloadable(name)}`, ...opened(t) }]
        }
        if (name === undefined || !s || t.model === undefined) return []
        try {
          return [
            {
              n: t.n,
              surface: name,
              model: s.restore ? s.restore(t.model) : t.model,
              ...opened(t),
            },
          ]
        } catch (error) {
          const broken = unrestored({ n: t.n, surface: name, model: t.model }, error)

          return [{ n: t.n, surface: name, model: t.model, broken, ...opened(t) }]
        }
      })
      return {
        next: kept.next,
        ...roster.restored(saved),
        decisions: decided.restoredDecisions(saved),
        ...(Array.isArray(kept.closed) && {
          closed: kept.closed
            .filter(isClosed)
            .slice(-REMEMBERED)
            .map(({ title, ...c }) => ({ ...c, ...(typeof title === "string" && { title }) })),
        }),
        tabs,
      }
    },
    start(model) {
      return model.tabs.flatMap((t) => (attempt(t, (s) => s.start?.(t.model) ?? [])?.ok ?? []).map((command: unknown) => ({ n: t.n, surface: t.surface, command })))
    },
    update(model, message) {
      const result = (() => {
        if (message.kind === "call") {
          const at = addressed(message.path)

          if (!at) return pagesAt(message.path).update(model, message)

          const tab = tabAt(model, at)

          if (!tab) return { refused: gone(model, message.path) ?? `nothing at ${message.path}` }

          return called(tab, { ...message, path: at.path }, model)
        }

        const tab = model.tabs.find((t) => t.n === message.n)

        if (!tab) return { model }

        const res = attempt(tab, (s) => s.update(tab.model, message.event))

        return !res ? { model } : wrapped(tab, res.ok, model)
      })()

      if ("refused" in result) return result

      return { ...result, model: timed(model, result.model, Date.now()) }
    },
    view(model, path, actor) {
      const at = addressed(path)

      if (!at && path === "/") return rooted(model, actor)
      if (!at) return pagesAt(path).view(model, path)

      const tab = tabAt(model, at)

      if (!tab) return undefined

      const stamp = options.stamp?.(tab.surface)

      if (stamp === undefined) return tabView(tab, at.path, actor)

      // A view of a tab whose surface has a stamp is made once for each stamp, as what it says at / is.
      const s = held.get(tab.surface)
      const key = `${actor ?? ""}\0${at.path}`
      const byPath = shownAt.get(tab) ?? new Map<string, { s: AnySurface | undefined; stamp: unknown; view: View | undefined }>()
      const kept = byPath.get(key)

      if (kept && kept.s === s && kept.stamp === stamp) return kept.view

      const fresh = tabView(tab, at.path, actor)

      if (byPath.size >= KEPT_PATHS) byPath.delete(byPath.keys().next().value!)
      byPath.set(key, { s, stamp, view: fresh })
      shownAt.set(tab, byPath)

      return fresh
    },
    absent(model, path) {
      return gone(model, path) ?? `nothing at ${path}`
    },
    working(model) {
      return model.tabs.some((t) => attempt(t, (s) => s.working?.(t.model) ?? false)?.ok ?? false)
    },
    session(c) {
      try {
        return held.get(c.surface)?.session?.(c.command) ?? false
      } catch {
        return false
      }
    },
    async run(c, send, signal) {
      const s = held.get(c.surface)

      if (!s) return
      await s.run(c.command, (event) => send({ kind: "tab", n: c.n, event }), signal)
    },
    failed(c, error) {
      const s = held.get(c.surface)

      return { kind: "tab", n: c.n, event: s ? s.failed(c.command, error) : { kind: "failed" } }
    },
  })
}
