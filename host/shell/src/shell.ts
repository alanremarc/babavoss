// The shell: the root baba of a session, the root skill's (`babavoss`). Its own places, /skills and /settings, are its
// skill's baba's routes, held as no tab: that baba is always there, opened and closed by no one. Holds the babas
// discovered in skills, listed in the person's order (saved for the project, as arrange leaves it) and after those in
// the fixed order (project first, then global, alphabetical within each), and their open tabs, one a baba, each at
// /NAME; prefixes tab view paths and notices under the tab's address, isolates baba errors per tab, and offers open,
// open_path, close, show and arrange at /.
import { action, isPerson, revealed, baba, view, who, type AnyBaba, type Call, type Json, type Notice, type Baba, type Update, type View } from "../../../core/index.ts"
import { offers, type Offer, type Offered } from "../../runtime/present/present.ts"
import { OWN_SKILL } from "../../runtime/manifest.ts"

export type Tab = { n: number; surface: string; model: unknown; broken?: string; opened?: number; by?: string }
export type Closed = { n: number; surface: string; by: "person" | "agent"; title?: string; opened?: number; closed?: number }
export type Pointed = { at: string; n: number }
export type ShellModel = { tabs: Tab[]; next: number; pointed?: Pointed; closed?: Closed[] }
export type ShellEvent = { kind: "tab"; n: number; event: { kind: string } }
export type ShellCommand = { n: number; surface: string; command: unknown }

/** Hook allowing the shell to discover newly added skills or mount ad-hoc babas by path into the running supervisor. */
export type BabaLifecycle = {
  mount?: (targetPath: string) => { name: string; baba: AnyBaba }
  resolve?: (name: string) => { baba: AnyBaba; global?: boolean } | undefined
}

export type ShellOptions = {
  title?: string
  /** Northern agent name for this session, surfaced at `/` so the agent knows its own identity. */
  agent?: string
  broken?: Record<string, string>
  lifecycle?: BabaLifecycle
  /** Babas found in the person's own skill directories, listed after the project's. */
  global?: Iterable<string>
  /** The SKILL.md that teaches a baba, as its agent would open it; each open tab's row names it. */
  skillOf?: (name: string) => string | undefined
  /** The project's saved order of babas by name, read as it now stands (another session may have saved it), and where arrange saves a new one. */
  order?: { saved: () => string[]; save: (names: string[]) => void }
  /**
   * What a baba's views are made of beyond its tab's model, as a value that changes whenever they may read otherwise, as
   * a process-isolated baba's kept views do; undefined for a baba whose views are its model's alone. Where a baba
   * has one, what a tab of it says at / is made once for each stamp and kept.
   */
  stamp?: (baba: string) => unknown
}

export const EMPTY = "no babas discovered yet; scaffold one with `baba new NAME` or open any baba by path with `baba open PATH`"
const REMEMBERED = 20
/** How many paths of one tab have their views kept, for each version of the tab. */
const KEPT_PATHS = 32

const NAMED = /^\/([a-z][a-z0-9-]*)(\/.*)?$/
const rest = (tail: string | undefined) => (tail && tail !== "/" ? tail.replace(/\/$/, "") : "/")

/** The root's own places: routes of the root skill's baba, which stand at the same paths of the root. */
export const PLACES = [
  { at: "/skills", title: "Skills" },
  { at: "/settings", title: "Settings" },
] as const

/** Whether a path is in one of the root's own places. */
export const inPlace = (path: string) => PLACES.some((place) => path === place.at || path.startsWith(`${place.at}/`))

/**
 * The tab a path names by its baba's name, and the path within it; a path in the root's own places names the root
 * skill's baba, at the same path; undefined for a path that names none.
 */
export const addressed = (path: string): { name: string; path: string } | undefined => {
  if (inPlace(path)) return { name: OWN_SKILL, path: rest(path) }

  const m = NAMED.exec(path)

  return m ? { name: m[1]!, path: rest(m[2]) } : undefined
}

/** Where a tab stands: /NAME, its baba's name; the root skill's baba stands at the root, its paths its own. */
export const addressOf = (tab: { surface: string }) => (tab.surface === OWN_SKILL ? "" : `/${tab.surface}`)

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

/** Baba names with those in `saved` first, in its order, and the rest after: the project's, then the `globals`, alphabetical within each. */
export function arranged(names: readonly string[], saved: readonly string[], globals: ReadonlySet<string>): string[] {
  const first = saved.filter((name, i) => names.includes(name) && saved.indexOf(name) === i)
  const rest = names.filter((name) => !first.includes(name)).sort((a, b) => Number(globals.has(a)) - Number(globals.has(b)) || a.localeCompare(b))

  return [...first, ...rest]
}

/** The session shell baba over discovered `babas`. */
export function shell(babas: Record<string, AnyBaba>, options: ShellOptions = {}): Baba<ShellModel, ShellEvent, ShellCommand> {
  const title = options.title ?? "baba"
  const agentName = options.agent
  const lifecycle = options.lifecycle
  const globals = new Set(options.global ?? [])
  const held = new Map(Object.entries(babas))
  const unloaded = new Map(Object.entries(options.broken ?? {}).filter(([name]) => !held.has(name)))
  const unloadable = (name: string) => `the ${name} baba does not load (${unloaded.get(name)}); fix its code, and it is loaded again`

  for (const name of [...held.keys(), ...unloaded.keys()]) {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`A baba's name is lowercase kebab-case: ${name}`)
  }

  const tabAt = (model: ShellModel, place: { name: string }) => model.tabs.find((t) => t.surface === place.name)
  // The babas a person or an agent opens: every one held but the root skill's, which is the shell's own.
  const openable = () => [...held.keys(), ...unloaded.keys()].filter((name) => name !== OWN_SKILL)
  const own = (tab: Tab) => tab.surface === OWN_SKILL
  // The root skill's baba stands in the model as a tab no one opened, numbered 0, so its places are there from the first.
  const withRoot = (model: ShellModel): ShellModel => {
    const s = held.get(OWN_SKILL)

    return !s || model.tabs.some(own) ? model : { ...model, tabs: [{ n: 0, surface: OWN_SKILL, model: s.init() }, ...model.tabs] }
  }
  const saved = () => options.order?.saved() ?? []
  // The saved order first, then the rest in the fixed order: the project's first, then the person's own, alphabetical within each.
  const listed = (names: Iterable<string>) => arranged([...names], saved(), globals)
  const skillAt = (name: string) => options.skillOf?.(name)
  // Who opened a tab, as an agent reads it: the person, root, or a named actor.
  const whoOf = (actor: string) => (isPerson(actor) ? "the person" : who(actor))
  const pointing = (model: ShellModel, at: string): Pointed => ({ at, n: (model.pointed?.n ?? 0) + 1 })

  const attempt = <T>(tab: Tab, fn: (s: AnyBaba) => T): { ok: T } | undefined => {
    if (tab.broken !== undefined) return undefined
    try {
      return { ok: fn(held.get(tab.surface)!) }
    } catch {
      return undefined
    }
  }

  const unrestored = (tab: Tab, error: unknown) =>
    `tab ${tab.n} is broken: its ${tab.surface} baba cannot restore the state the tab keeps (${message(error)}); ` +
    "close the tab to drop it, or fix the baba's restore to read it"

  const unshown = (tab: Tab, error: unknown): string => {
    const s = held.get(tab.surface)!

    try {
      s.view(s.init(), "/")
    } catch {
      return `tab ${tab.n} is broken: its ${tab.surface} baba fails in its own code (${message(error)}); fix the baba's code`
    }

    return `tab ${tab.n} is broken: its ${tab.surface} baba fails on the state the tab keeps (${message(error)}); close the tab to drop it, or fix the baba's code`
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
      return { broken: `${addressOf(tab)}${path} cannot be shown: its ${tab.surface} baba fails there (${message(error)})` }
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

    return `${what}: open it with open name=${name} at /`
  }

  // A baba has one tab: opening it again focuses that tab, and an agent's open brings it to the front.
  const opening = (model: ShellModel, name: string, s: AnyBaba, actor: string): Update<ShellModel, ShellCommand> => {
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
      return { refused: `no ${name} tab is opened: its baba fails as it opens (${message(error)}); fix the baba's code` }
    }
  }

  const open = action({
    name: "open",
    description: "open a baba tab (or bring it to the front if already open)",
    subject: { name: "string" },
    inputs: {},
    update(model: ShellModel, { name }, call): Update<ShellModel, ShellCommand> {
      if (name === OWN_SKILL) return { refused: `${OWN_SKILL} is the shell itself, opened by no one: its places are /skills and /settings` }

      let s = held.get(name)

      if (!s && !unloaded.has(name) && lifecycle?.resolve) {
        const discovered = lifecycle.resolve(name)

        if (discovered) {
          held.set(name, discovered.baba)
          heldNow += 1
          if (discovered.global) globals.add(name)
          s = discovered.baba
        }
      }
      if (unloaded.has(name)) return { refused: `no ${name} tab is opened: ${unloadable(name)}` }
      if (!s) return { refused: `no baba ${name}` }

      return opening(model, name, s, call.actor)
    },
  })

  const close = action({
    name: "close",
    description: "close this tab: its baba stops, and opening it again starts it afresh",
    subject: { n: "number" },
    inputs: {},
    update(model: ShellModel, { n }, call): Update<ShellModel, ShellCommand> {
      const tab = model.tabs.find((t) => t.n === n)

      if (tab && own(tab)) return { refused: `${OWN_SKILL} is the shell itself: its places are not closed` }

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

      if (!place) return { refused: `${at} is not in a tab: show a tab's address, /NAME, the root's /skills or /settings, or a path below one` }

      const tab = tabAt(model, place)

      if (!tab) return { refused: gone(model, at) ?? `nothing at ${at}` }

      // Read as its caller reads it: a skill's baba's path is fetched for the caller just before (door.ts), and kept under its name.
      const seen = shown(tab, place.path, call.actor)

      if ("broken" in seen) return { refused: seen.broken }
      if (!seen.ok) return { refused: `nothing at ${at}: the ${tab.surface} baba has no such path` }

      return { model: { ...model, pointed: pointing(model, addressOf(tab) + (place.path === "/" ? "" : place.path)) } }
    },
  })

  const openPathAction = action({
    name: "open_path",
    description: "mount a baba package or skill directory by path and open it in a tab",
    subject: {},
    inputs: { path: { type: "string", kind: "path" } },
    update(model: ShellModel, { path }, call): Update<ShellModel, ShellCommand> {
      const target = path.trim()

      if (!target) return { refused: "path is required" }
      if (!lifecycle?.mount) return { refused: "mounting a baba by path is not configured for this shell" }

      let mounted: { name: string; baba: AnyBaba }

      try {
        mounted = lifecycle.mount(target)
      } catch (error) {
        return { refused: `cannot open ${target}: ${message(error)}` }
      }

      const { name, baba: s } = mounted

      held.set(name, s)
      heldNow += 1
      globals.delete(name)
      unloaded.delete(name)

      return opening(model, name, s, call.actor)
    },
  })

  const arrange = action({
    name: "arrange",
    description: "set the order of the babas, saved for the project: names, first to last, separated by spaces; those not named keep their order after them",
    subject: {},
    inputs: { order: "string" },
    update(model: ShellModel, { order }): Update<ShellModel, ShellCommand> {
      const known = openable()
      const names = [...new Set(order.split(/[\s,]+/).filter(Boolean))]
      const unknown = names.filter((name) => !known.includes(name))

      if (!names.length) return { refused: "name the babas in the order they go, first to last, as listed at /" }
      if (unknown.length) return { refused: `no baba ${unknown.join(", ")}: arrange names babas listed at /` }
      // Those not named keep their order after the named; a saved name not here now, as one uninstalled for a while, keeps its place last.
      const gone = saved().filter((name) => !known.includes(name))

      options.order?.save([...names, ...listed(known).filter((name) => !names.includes(name)), ...gone])

      return { model: { ...model } }
    },
  })

  const desktop = view([open, close, show, arrange, openPathAction], {
    "/": (model) => ({
      title,
      ...(agentName && { agent: agentName }),
      ...(!openable().length && { empty: EMPTY }),
      ...(held.has(OWN_SKILL) && { places: PLACES.map((place) => ({ ...place, surface: OWN_SKILL })) }),
      babas: listed(openable()).map((name) => {
        const s = held.get(name)

        return s ? { name, description: s.description, open: open.bind({ name }) } : { name, broken: unloadable(name) }
      }),
      tabs: model.tabs.filter((tab) => !own(tab)).map((tab) => ({
        at: addressOf(tab),
        n: tab.n,
        surface: tab.surface,
        ...(tab.by && { by: whoOf(tab.by) }),
        ...(skillAt(tab.surface) && { skill: skillAt(tab.surface) }),
        close: close.bind({ n: tab.n }),
      })),
      ...(model.tabs.length > 0 && { show: show.bind({}) }),
      ...(openable().length > 1 && { arrange: arrange.bind({}) }),
      ...(lifecycle?.mount && { open_path: openPathAction.bind({}) }),
      ...(model.pointed && { pointed: model.pointed }),
    }),
  })

  // Each change to which babas are held or cannot load, counted: the view of / is made again once this moves.
  let heldNow = 0
  // The view of / for each actor, with what it was made of: the model, the saved order, each tab's skill and its baba's stamp.
  const roots = new Map<string | undefined, { model: ShellModel; order: string[]; held: number; made: string; view: View }>()

  /**
   * The view of /, made again only where what it is made of moved: the model, the saved order, the babas held, and each
   * tab's skill and stamp; where a tab's baba has no stamp, its views are its model's alone and only the model counts.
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
    const iconed = (rows: View[], name: (row: View) => unknown) =>
      rows.map((row) => {
        const named = name(row)
        const icon = typeof named === "string" ? held.get(named)?.icon : undefined

        return icon ? { ...row, icon } : row
      })
    const babasList = person ? iconed(home.babas as View[], (row) => row.name) : home.babas
    // The person's page draws the root's own places under the root skill's icon.
    const places = person && Array.isArray(home.places) ? { places: iconed(home.places as View[], (row) => row.surface) } : {}
    const root = { title: rootTitle, ...(person ? rest : all), babas: babasList, tabs, ...places }

    return person ? revealed(root) : root
  }

  // The views of each tab at the paths read, for each actor, with what each was made of.
  const shownAt = new WeakMap<Tab, Map<string, { s: AnyBaba | undefined; stamp: unknown; view: View | undefined }>>()

  const tabView = (tab: Tab, path: string, actor?: string): View | undefined => {
    const seen = shown(tab, path, actor)

    if ("broken" in seen) return { at: `${addressOf(tab)}${path === "/" ? "" : path}`, broken: seen.broken }

    return seen.ok === undefined ? undefined : revealed(whole(seen.ok, addressOf(tab)))
  }

  type Said = { title?: string; actions?: Offered[]; facts?: Json; broken?: string }
  // What each tab said at / for each actor, with what it was made of: the tab, its baba and the baba's stamp.
  const sayings = new WeakMap<Tab, Map<string | undefined, { s: AnyBaba | undefined; stamp: unknown; said: Said }>>()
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
      at: typeof at === "string" && at.startsWith("/") && at !== "/" ? address + at : address || PLACES[0].at,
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
      return { refused: `tab ${tab.n} is unchanged: its ${tab.surface} baba fails on ${call.handle} (${message(error)}); fix the baba's code` }
    }
  }

  return baba<ShellModel, ShellEvent, ShellCommand>({
    description: "The session's babas, each opened as a tab",
    init: () => withRoot({ tabs: [], next: 1 }),
    restore(saved): ShellModel {
      const kept = saved as
        | { tabs?: { n: number; surface?: string; model: unknown; opened?: unknown; by?: unknown }[]; next?: number; closed?: unknown }
        | undefined
      const opened = (t: { opened?: unknown; by?: unknown }) => ({ ...(typeof t.opened === "number" && { opened: t.opened }), ...(typeof t.by === "string" && { by: t.by }) })

      if (!kept || !Array.isArray(kept.tabs) || typeof kept.next !== "number") throw new Error("saved shell state has no tabs and next number")

      // A baba has one tab: where an older shell kept several, the first stays.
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
      return withRoot({
        next: kept.next,
        ...(Array.isArray(kept.closed) && {
          closed: kept.closed
            .filter(isClosed)
            .slice(-REMEMBERED)
            .map(({ title, ...c }) => ({ ...c, ...(typeof title === "string" && { title }) })),
        }),
        tabs,
      })
    },
    start(model) {
      return model.tabs.flatMap((t) => (attempt(t, (s) => s.start?.(t.model) ?? [])?.ok ?? []).map((command: unknown) => ({ n: t.n, surface: t.surface, command })))
    },
    update(model, message) {
      const result = (() => {
        if (message.kind === "call") {
          const at = addressed(message.path)

          if (!at) return desktop.update(model, message)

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
      if (!at) return desktop.view(model, path)

      const tab = tabAt(model, at)

      if (!tab) return undefined

      const stamp = options.stamp?.(tab.surface)

      if (stamp === undefined) return tabView(tab, at.path, actor)

      // A view of a tab whose baba has a stamp is made once for each stamp, as what it says at / is.
      const s = held.get(tab.surface)
      const key = `${actor ?? ""}\0${at.path}`
      const byPath = shownAt.get(tab) ?? new Map<string, { s: AnyBaba | undefined; stamp: unknown; view: View | undefined }>()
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
