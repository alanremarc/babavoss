// The shell: the root surface of a .baba/, which the framework provides. It holds the project's surfaces, each opened as a
// tab as often as wanted, and at / it is the desktop: every surface with what it is for and `open`, and every open tab
// with its surface's facts, so what changes in a tab is in the agent's present. A tab stands at its address and its surface's
// own paths below it: /NAME, the surface's name, for the tab that holds it, which is the one opened while no other tab of
// that surface held it, until it closes; /tabs/N for another, and for any tab, always. So a path written down survives the
// tab being closed and opened again, and never moves to another open tab. The surface never knows: the paths its views name
// under `at`, and its notices, are given whole, below the tab's address, on the way out, a notice with its surface's name.
// What stood at a path that is gone is said where it is asked for: which tab closed, by whom, and where its surface is
// now. A tab's surface is read the same by the agent and the person. The agent marks a place in a tab important to the
// person with `show`, which brings a tab or path inside it to the front of their page.
// Every commit is kept as activity, who did what where, read on demand at /activity and named at / by one fact that
// never changes (activity.ts). What
// a surface throws breaks only what it was asked for: a tab it cannot restore or show at / is listed as broken, with why
// and what to do, and close stays offered; a path it cannot show says so, and the rest of the tab works; a tab it cannot
// open is not made. A surface whose code does not load is listed as broken with why, and cannot be opened; its open tabs
// keep what they hold, broken, until its code loads again. Shell-level features (settings modal, per-tab Edit Mode, and
// creating/deleting project surfaces) belong to the shell itself rather than built-in surfaces.
//
// Laid out as a surface is, src/surface.ts with its page in ui/index.tsx, it differs in two ways: it is made from the
// project's surfaces, so this is a function of them rather than a default export, and its page is the whole page rather
// than a component in a tab. scripts/open.ts makes it from the surfaces of the .baba/ it finds.
import { action, isPerson, revealed, surface, view, type AnySurface, type Call, type Json, type Notice, type Surface, type Update, type View } from "../../core/index.ts"
import { ACTIVITY, activityView, entryOf, PAGE, record, refusalOf, restored, stamp, without } from "./activity.ts"
import type { Entry, Tabs } from "./activity.ts"
import { sized, type Archive } from "./archive.ts"
import { pickNorthernName, validateSurfaceName } from "./scaffold.ts"
import { offers, type Offer, type Offered } from "../../core/present/present.ts"

/**
 * `broken`: why the tab's surface could not restore its kept model, or does not load, which is then kept as it was saved.
 * `named`: the tab holds its surface's name, so /NAME addresses it. `opened`: when, in ms since the epoch; absent in state
 * kept before it.
 */
export type Tab = { n: number; surface: string; model: unknown; broken?: string; named?: true; opened?: number }
/**
 * A tab closed, by whom, whether it held its surface's name, the title it had, and when it opened and closed: what a path
 * into it is answered with, and what the archive keeps of it.
 */
export type Closed = { n: number; surface: string; by: "person" | "agent"; named?: true; title?: string; opened?: number; closed?: number }
/** Where the agent last brought the person, and how many times it has: the page goes there when the count moves. */
export type Pointed = { at: string; n: number }
/** `activity`: who did what in the session's tabs, oldest first (activity.ts). */
export type ShellModel = { tabs: Tab[]; next: number; pointed?: Pointed; activity?: Entry[]; closed?: Closed[] }
/**
 * `t`: when the shell's run heard the event, in ms since the epoch, for its activity. Whose it is, for the activity too:
 * `actor`, who called what started the work it reports; else the world's, `heard` naming what heard it.
 */
export type ShellEvent =
  | { kind: "tab"; n: number; event: { kind: string }; t?: number; actor?: string; heard?: string }
  | { kind: "surface-created"; name: string; t?: number; actor?: string; heard?: string }
  | { kind: "surface-renamed"; from: string; to: string; t?: number; actor?: string; heard?: string }
  | { kind: "surface-deleted"; name: string; removedFiles: boolean; t?: number; actor?: string; heard?: string }
  | { kind: "surface-failed"; why: string; t?: number; actor?: string; heard?: string }
/** A tab's command or a shell-level surface lifecycle command. */
export type ShellCommand =
  | { kind?: "tab"; n: number; surface: string; command: unknown; actor?: string; heard?: string }
  | { kind: "create-surface"; name: string; actor?: string; heard?: string }
  | { kind: "rename-surface"; from: string; to: string; actor?: string; heard?: string }
  | { kind: "delete-surface"; name: string; actor?: string; heard?: string }

/** Hooks allowing the shell to create, rename, delete, and ad-hoc mount surfaces live in the running supervisor. */
export type SurfaceLifecycle = {
  create: (name: string) => Promise<AnySurface> | AnySurface
  rename?: (from: string, to: string) => Promise<AnySurface> | AnySurface
  delete: (name: string) => Promise<{ removedFiles: boolean }> | { removedFiles: boolean }
  mount?: (targetPath: string) => { name: string; surface: AnySurface }
}

/** What the desktop says when there is no surface to open: how one is made. */
export const EMPTY = "no surfaces discovered yet; create one from the launcher, via create_surface at /, or with `baba new NAME`"
/** What the desktop says where there is no project root. */
export const MISSING = "no surfaces discovered yet; scaffold one with `baba new NAME` or open any surface directory with `baba open PATH`"
/** The name a tab of state kept from before gives the picker, which the shell no longer has: its desktop lists the surfaces. */
const PICKER = "surfaces"

/** The surfaces that come with the shell (none by default: settings and edit mode are shell features). */
export const OWN: Record<string, AnySurface> = {}
/** The shell's own surfaces of which one tab is enough: opening another shows the one open. */
const SINGLE = new Set<string>()

/** Where the archive of the session's closed tabs is read. */
export const CLOSED = `${ACTIVITY}/closed`
/** What a tab's close says becomes of it. */
const ARCHIVED = `its state and log are kept read only in the archive of closed tabs, ${CLOSED}`

/** The shell's own paths: a surface cannot be named for them, or /NAME would stand on them. */
export const PATHS = ["tabs", "activity"]
/** How many closed tabs are remembered, so a path into one says where its surface went. */
const REMEMBERED = 20

/** The model after a commit at `when`, each tab it opened stamped with it, and each tab it closed with it and with when that tab opened. */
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

/** Whether tab n holds the same in both models: the same model, or one equal to it. */
const same = (before: ShellModel, after: ShellModel, n: number): boolean => {
  const a = before.tabs.find((t) => t.n === n)?.model
  const b = after.tabs.find((t) => t.n === n)?.model

  return a === b || JSON.stringify(a) === JSON.stringify(b)
}
/** Whose a command's events are: the caller's, or the world's, by what heard it. */
type Origin = { actor?: string; heard?: string }
/** Whose an event is, as it arrives: as its command said, the world's where it says nothing. */
const originOf = (e: ShellEvent): Origin => (e.actor !== undefined ? { actor: e.actor } : e.heard !== undefined ? { heard: e.heard } : {})

const TAB = /^\/tabs\/(\d+)(\/.*)?$/
const NAMED = /^\/([a-z][a-z0-9-]*)(\/.*)?$/
const rest = (tail: string | undefined) => (tail && tail !== "/" ? tail.replace(/\/$/, "") : "/")

/** The tab a path stands in by its number, /tabs/N, and the path within it. */
export const within = (path: string): { n: number; path: string } | undefined => {
  const m = TAB.exec(path)

  return m ? { n: Number(m[1]), path: rest(m[2]) } : undefined
}

/** The tab a path names, by number or by its surface's name, and the path within it; undefined where it is the shell's own. */
export const addressed = (path: string): ({ n: number } | { name: string }) & { path: string } | undefined => {
  const tab = within(path)

  if (tab) return tab

  const m = NAMED.exec(path)

  return m && !PATHS.includes(m[1]!) ? { name: m[1]!, path: rest(m[2]) } : undefined
}

/** Where a tab stands: /NAME where it holds its surface's name, else /tabs/N. */
export const addressOf = (tab: { n: number; surface: string; named?: true }) => (tab.named ? `/${tab.surface}` : `/tabs/${tab.n}`)

const isClosed = (c: unknown): c is Closed => {
  const x = c as Partial<Closed> | null

  return !!x && typeof x.n === "number" && typeof x.surface === "string" && (x.by === "person" || x.by === "agent")
}
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const isHandle = (value: Json | undefined) => !!value && typeof value === "object" && !Array.isArray(value) && value.kind === "handle"

/** A view with the paths it names under `at` put below `address`: what the surface calls /notes/1 is /tabs/2/notes/1 to its readers. */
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

/** Every list of rows in a view whose rows each name their own path under `at`. */
function placed(value: Json | undefined, out: Row[][] = []): Row[][] {
  if (Array.isArray(value)) {
    if (value.length && value.every((v) => isRow(v) && typeof v.at === "string" && v.at.startsWith("/"))) out.push(value as Row[])
    for (const v of value) placed(v, out)
  } else if (isRow(value)) for (const v of Object.values(value)) placed(v, out)

  return out
}

/** A row's path with the segment that is its value of `column` named by the column in capitals; undefined where none is. */
const template = (row: Row, column: string) => {
  const segments = String(row.at).split("/")
  const i = segments.lastIndexOf(String(row[column]))

  return i > 0 && isScalar(row[column]) ? segments.map((s, j) => (j === i ? column.toUpperCase() : s)).join("/") : undefined
}

/**
 * The actions every row of a list offers at its own path, as one pattern: the path with a column's name in capitals where
 * each row's value stands, as `/issues/N`, and each action with its fixed arguments so named, `n=N`. An action whose
 * inputs or words differ from row to row, or whose fixed argument is no column's value, is left out: its row's path is
 * read for it. `offersAt` gives a row's actions by its path; undefined where there is no pattern or no action.
 */
export function patterned(rows: Row[], offersAt: (path: string) => Offer[]): { at: string; offers: Offer[] } | undefined {
  if (rows.length < 2) return undefined

  const column = Object.keys(rows[0]!).find((c) => c !== "at" && template(rows[0]!, c) !== undefined && rows.every((r) => template(r, c) === template(rows[0]!, c)))

  if (!column) return undefined

  const at = template(rows[0]!, column)!
  const found = new Map<string, Offer | false>()

  for (const row of rows)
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

  const kept = [...found.values()].filter((o): o is Offer => !!o)

  return kept.length ? { at, offers: kept } : undefined
}

/** A view's facts: what it says, without the handles it offers. */
function facts(value: Json | undefined): Json | undefined {
  if (Array.isArray(value)) return value.map((v) => facts(v) ?? null)
  if (!value || typeof value !== "object") return value

  return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => (isHandle(v) ? [] : [[k, facts(v)]])))
}

/**
 * The shell over `surfaces`, by name. `baba` is the .baba/ they are from; where there is none, the desktop says so.
 * `broken` names the surfaces of that .baba/ whose code did not load, with why (loading.ts). `title` names the root at /,
 * from the configuration (titleOf in ../../core/config.ts).
 * A session's state kept from before is read as it was: its picker tab is dropped, and a tab's `util` is its surface.
 */
export function shell(
  surfaces: Record<string, AnySurface>,
  baba?: string,
  broken: Record<string, string> = {},
  own: Record<string, AnySurface> = OWN,
  title = "baba",
  archive: Archive = { closed: () => [], log: () => undefined },
  lifecycle?: SurfaceLifecycle
): Surface<ShellModel, ShellEvent, ShellCommand> {
  const builtins = own
  const held = new Map([...Object.entries(surfaces).filter(([name]) => !(name in builtins) && !PATHS.includes(name)), ...Object.entries(builtins)])
  const unloaded = new Map(Object.entries(broken).filter(([name]) => !held.has(name)))
  /** Why a surface that does not load is broken, and what mends it. */
  const unloadable = (name: string) => `the ${name} surface does not load (${unloaded.get(name)}); fix its code, and it is loaded again`

  for (const name of [...held.keys(), ...unloaded.keys()]) if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`A surface's name is lowercase kebab-case: ${name}`)

  const open = action({
    name: "open",
    // One description for every surface, so the present says them in one line: what the name does not, that a tab is new.
    description: "in a new tab, unless its surface keeps one",
    subject: { surface: "string" },
    inputs: {},
    update(model: ShellModel, { surface: name }): Update<ShellModel, ShellCommand> {
      const s = held.get(name)

      if (unloaded.has(name)) return { refused: `no ${name} tab is opened: ${unloadable(name)}` }
      if (!s) return { refused: `no surface ${name}` }

      const one = SINGLE.has(name) ? model.tabs.find((t) => t.surface === name) : undefined

      if (one) return { model: { ...model, pointed: { at: `/tabs/${one.n}`, n: (model.pointed?.n ?? 0) + 1 } } }

      // A tab that would be broken from the start is not made: its surface's code is at fault, and the refusal says how.
      try {
        const named = !model.tabs.some((t) => t.surface === name && t.named)
        const tab: Tab = { n: model.next, surface: name, model: s.init(), ...(named && { named: true as const }) }

        s.view(tab.model, "/")

        const commands = (s.start?.(tab.model) ?? []).map((command: unknown) => ({ n: tab.n, surface: name, command }))

        return { model: { ...model, tabs: [...model.tabs, tab], next: model.next + 1 }, commands }
      } catch (error) {
        return { refused: `no ${name} tab is opened: its surface fails as it opens (${message(error)}); fix the surface's code` }
      }
    },
  })
  const close = action({
    name: "close",
    description: ARCHIVED,
    subject: { n: "number" },
    inputs: {},
    update(model: ShellModel, { n }, call): Update<ShellModel, ShellCommand> {
      const tab = model.tabs.find((t) => t.n === n)
      const by = isPerson(call.actor) ? ("person" as const) : ("agent" as const)
      const title = tab && attempt(tab, (s) => s.view(tab.model, "/")?.title)?.ok
      const was: Closed | undefined = tab && { n, surface: tab.surface, by, ...(tab.named && { named: true as const }), ...(typeof title === "string" && { title }) }
      const closed = was ? [...(model.closed ?? []), was] : model.closed

      return { model: { ...model, tabs: model.tabs.filter((t) => t.n !== n), ...(closed && { closed: closed.slice(-REMEMBERED) }) } }
    },
  })
  // Brings a tab or a route inside it to the front of the person's page; dropped on restore so refreshes don't re-jump.
  const show = action({
    name: "show",
    description: "brings a tab or path inside it to the front of the person's page",
    subject: {},
    inputs: { at: { type: "string", kind: "path" } },
    update(model: ShellModel, { at }): Update<ShellModel, ShellCommand> {
      const place = addressed(at)

      if (!place) return { refused: `${at} is not in a tab: show a tab's address, /NAME or /tabs/N, or a path below it` }

      const tab = tabAt(model, place)

      if (!tab) return { refused: gone(model, at) ?? `nothing at ${at}` }

      const seen = shown(tab, place.path)

      if ("broken" in seen) return { refused: seen.broken }
      if (!seen.ok) return { refused: `nothing at ${at}: the ${tab.surface} surface has no such path` }

      const path = `/tabs/${tab.n}${place.path === "/" ? "" : place.path}`

      return { model: { ...model, pointed: { at: path, n: (model.pointed?.n ?? 0) + 1 } } }
    },
  })
  /** The open tab a place names: by number, or the tab that holds the name. */
  const tabAt = (model: ShellModel, place: { n: number } | { name: string }) =>
    "n" in place ? model.tabs.find((t) => t.n === place.n) : model.tabs.find((t) => t.surface === place.name && t.named)
  /** A path as the shell keeps it, by the number of the open tab it names; as it is where it names none. */
  const kept = (model: ShellModel, path: string) => {
    const place = addressed(path)
    const tab = place && tabAt(model, place)

    return tab ? `/tabs/${tab.n}${place.path === "/" ? "" : place.path}` : path
  }
  /** A path as the agent and the page read it: below the address of the open tab it names; as it is where it names none. */
  const stable = (model: ShellModel, path: string) => {
    const place = addressed(path)
    const tab = place && tabAt(model, place)

    return tab ? addressOf(tab) + (place.path === "/" ? "" : place.path) : path
  }
  /**
   * What answers a path into a tab that is not open, in place of nothing: the tab it named closed, by whom, and where its
   * surface is now, or how to open it; undefined where the path names no surface's tab that was.
   */
  const gone = (model: ShellModel, path: string): string | undefined => {
    const place = addressed(path)

    if (!place || tabAt(model, place)) return undefined

    const closed = [...(model.closed ?? [])].reverse()
    const was = "n" in place ? closed.find((c) => c.n === place.n) : closed.find((c) => c.surface === place.name && c.named)
    const name = "n" in place ? was?.surface : place.name

    if (name === undefined || (!held.has(name) && !unloaded.has(name))) return undefined

    const head = "n" in place ? `/tabs/${place.n}` : `/${name}`
    const what = !was ? `no ${name} tab is open` : `${head}, the ${name} tab ${was.n}, was closed by the ${was.by}, its log kept at ${CLOSED}/${was.n}`
    const holder = model.tabs.find((t) => t.surface === name && t.named)
    const other = model.tabs.find((t) => t.surface === name)

    if (unloaded.has(name)) return `${what}; ${unloadable(name)}`
    if (holder) return `${what}; ${name} is now at /${name} (tab ${holder.n})`
    if (other) return `${what}; the ${name} tab open is /tabs/${other.n}, and open surface=${name} at / opens one at /${name}`

    return `${what}: open one with open surface=${name} at /, and it is at /${name}`
  }
  /** Why a tab is broken when its surface cannot restore what it keeps: the fault is the kept state, or the restore. */
  const unrestored = (tab: Tab, error: unknown) =>
    `tab ${tab.n} is broken: its ${tab.surface} surface cannot restore the state the tab keeps (${message(error)}); ` +
    "the state is likely from earlier code of the surface: close the tab to drop it, or fix the surface's restore to read it"
  /**
   * Why a tab is broken when its surface throws at / on the model it keeps, as far as can be told: one it shows a fresh
   * model on points at the kept state; one it fails on a fresh model too has its code at fault, which closing does not mend.
   */
  const unshown = (tab: Tab, error: unknown): string => {
    const s = held.get(tab.surface)!

    try {
      s.view(s.init(), "/")
    } catch {
      return (
        `tab ${tab.n} is broken: its ${tab.surface} surface fails in its own code (${message(error)}), on a fresh state as on the one the tab keeps: ` +
        "fix the surface's code; closing the tab will not help"
      )
    }

    return (
      `tab ${tab.n} is broken: its ${tab.surface} surface fails on the state the tab keeps (${message(error)}) but not on a fresh one; ` +
      "the state is likely from earlier code of the surface: close the tab to drop it, or fix the surface's code to read it"
    )
  }
  /** The surface's answer for a tab, or nothing when it throws or the tab is broken: what one surface throws stays in its tab. */
  const attempt = <T>(tab: Tab, fn: (s: AnySurface) => T): { ok: T } | undefined => {
    if (tab.broken !== undefined) return undefined
    try {
      return { ok: fn(held.get(tab.surface)!) }
    } catch {
      return undefined
    }
  }
  /**
   * The surface's view of a tab at a path, or why it cannot be shown: the tab is broken when its surface cannot show it
   * at /; a path below that it cannot show is only that path's fault.
   */
  const shown = (tab: Tab, path: string): { ok: View | undefined } | { broken: string } => {
    if (tab.broken !== undefined) return { broken: tab.broken }

    const s = held.get(tab.surface)!
    let home: View | undefined

    try {
      home = s.view(tab.model, "/")
    } catch (error) {
      return { broken: unshown(tab, error) }
    }
    if (path === "/") return { ok: home }
    try {
      return { ok: s.view(tab.model, path) }
    } catch (error) {
      const failed = `its ${tab.surface} surface fails there (${message(error)})`

      return { broken: `${addressOf(tab)}${path} cannot be shown: ${failed}, while tab ${tab.n} works at /: fix the surface's code for this path` }
    }
  }
  /** The tabs activity says an entry's place by: the address of the open tab numbered n. */
  const live = (model: ShellModel): Tabs => ({
    at: (n) => {
      const tab = model.tabs.find((t) => t.n === n)

      return tab && addressOf(tab)
    },
  })
  const createSurfaceAction = action({
    name: "create_surface",
    description: "scaffold a clean-slate skill with a live surface in .agents/skills/NAME (empty name picks a random Northern character name)",
    subject: {},
    inputs: {
      name: { type: "string", kind: "line" },
    },
    update(model: ShellModel, { name }, call): Update<ShellModel, ShellCommand> {
      const clean = name.trim() || pickNorthernName([...held.keys(), ...unloaded.keys()])
      const invalid = validateSurfaceName(clean)

      if (invalid) return { refused: invalid }
      if (held.has(clean) || unloaded.has(clean)) return { refused: `surface "${clean}" already exists` }

      return { model, commands: [{ kind: "create-surface", name: clean, actor: call.actor }] }
    },
  })
  const renameSurfaceAction = action({
    name: "rename_surface",
    description: "rename a project-local skill surface in .agents/skills/ and update its open tabs",
    subject: {},
    inputs: {
      name: { type: "string", kind: "line" },
      to: { type: "string", kind: "line" },
    },
    update(model: ShellModel, { name, to }, call): Update<ShellModel, ShellCommand> {
      const from = name.trim()
      const next = to.trim()
      const invalid = validateSurfaceName(next)

      if (invalid) return { refused: invalid }
      if (from in builtins || PATHS.includes(from)) return { refused: `cannot rename built-in surface "${from}"` }
      if (!held.has(from) && !unloaded.has(from)) return { refused: `no surface ${from}` }
      if (from === next) return { refused: `surface is already named "${next}"` }
      if (held.has(next) || unloaded.has(next)) return { refused: `surface "${next}" already exists` }

      return { model, commands: [{ kind: "rename-surface", from, to: next, actor: call.actor }] }
    },
  })
  const deleteSurfaceAction = action({
    name: "delete_surface",
    description: "close a surface's tabs and delete its project-local skill folder if local (never deletes global or external skills)",
    subject: {},
    inputs: {
      name: { type: "string", kind: "line" },
    },
    update(model: ShellModel, { name }, call): Update<ShellModel, ShellCommand> {
      const clean = name.trim()

      if (clean in builtins || PATHS.includes(clean)) return { refused: `cannot delete built-in surface "${clean}"` }
      if (!held.has(clean) && !unloaded.has(clean)) return { refused: `no surface ${clean}` }

      return { model, commands: [{ kind: "delete-surface", name: clean, actor: call.actor }] }
    },
  })
  const openPathAction = action({
    name: "open_path",
    description: "mount a surface package or skill directory by path and open it in a tab",
    subject: {},
    inputs: {
      path: { type: "string", kind: "path" },
    },
    update(model: ShellModel, { path }): Update<ShellModel, ShellCommand> {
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
      unloaded.delete(name)

      const existing = model.tabs.find((t) => t.surface === name && t.named) ?? model.tabs.find((t) => t.surface === name)

      if (existing) {
        return { model: { ...model, pointed: { at: `/tabs/${existing.n}`, n: (model.pointed?.n ?? 0) + 1 } } }
      }

      try {
        const named = !model.tabs.some((t) => t.surface === name && t.named)
        const tab: Tab = { n: model.next, surface: name, model: s.init(), ...(named && { named: true as const }) }

        s.view(tab.model, "/")

        const commands = (s.start?.(tab.model) ?? []).map((command: unknown) => ({ n: tab.n, surface: name, command }))

        return {
          model: {
            ...model,
            tabs: [...model.tabs, tab],
            next: model.next + 1,
            pointed: { at: `/tabs/${tab.n}`, n: (model.pointed?.n ?? 0) + 1 },
          },
          commands,
        }
      } catch (error) {
        return { refused: `no ${name} tab is opened: its surface fails as it opens (${message(error)}); fix the surface's code` }
      }
    },
  })
  const desktop = view([open, close, show, createSurfaceAction, renameSurfaceAction, deleteSurfaceAction, openPathAction], {
    "/": (model) => ({
      title,
      ...(baba === undefined ? { missing: MISSING } : ![...held.keys()].some((name) => !(name in builtins)) && !unloaded.size && { empty: EMPTY }),
      surfaces: [
        ...[...held].map(([name, s]) => ({ name, description: s.description, open: open.bind({ surface: name }) })),
        ...[...unloaded.keys()].map((name) => ({ name, broken: unloadable(name) })),
      ],
      tabs: model.tabs.map((tab) => ({ at: addressOf(tab), n: tab.n, surface: tab.surface, close: close.bind({ n: tab.n }) })),
      ...(model.tabs.length > 0 && { show: show.bind({}) }),
      ...(lifecycle?.mount && { open_path: openPathAction.bind({}) }),
      ...(lifecycle && { create_surface: createSurfaceAction.bind({}) }),
      ...(lifecycle?.rename && ([...held.keys()].some((name) => !(name in builtins)) || unloaded.size > 0) && { rename_surface: renameSurfaceAction.bind({}) }),
      ...(lifecycle && ([...held.keys()].some((name) => !(name in builtins)) || unloaded.size > 0) && { delete_surface: deleteSurfaceAction.bind({}) }),
      ...(model.pointed && { pointed: { ...model.pointed, at: stable(model, model.pointed.at) } }),
      activity: { at: "/activity" },
    }),
    "/activity": (model) => {
      const read = activityView(model.activity ?? [], live(model))

      return read && { ...read, closed: { at: CLOSED } }
    },
    [CLOSED]: () => closedList(0),
    [`${CLOSED}/page/:k`]: (_, { k }) => closedList(Number(k)),
    [`${CLOSED}/:n`]: (_, { n }) => closedLog(Number(n)),
    [`${CLOSED}/:n/:upto`]: (_, { n, upto }) => closedLog(Number(n), Number(upto)),
    "/activity/:n": (model, { n }) => activityView(model.activity ?? [], live(model), Number(n)),
  })
  /** The session's closed tabs, the latest closed first, PAGE at a time from the k-th: each what it was and where its log is read. */
  const closedList = (k: number): View | undefined => {
    if (!Number.isInteger(k) || k < 0) return undefined

    const all = archive.closed()
    const shown = all.slice(k, k + PAGE)

    return {
      at: k ? `${CLOSED}/page/${k}` : CLOSED,
      about: "this session's closed tabs, read only, the latest closed first: the surface, its title, when it opened and closed, who closed it, and its log at at",
      kept: all.length,
      ...(!shown.length
        ? { tabs: "none" }
        : {
            tabs: shown.map((t) => ({
              n: t.n,
              surface: t.surface,
              ...(t.title !== undefined && { title: t.title }),
              ...(t.opened !== undefined && { opened: stamp(t.opened) }),
              closed: stamp(t.closed),
              by: t.by,
              entries: t.entries,
              size: sized(t.bytes),
              at: `${CLOSED}/${t.n}`,
            })),
          }),
      ...(k + PAGE < all.length && { earlier: { at: `${CLOSED}/page/${k + PAGE}` } }),
    }
  }
  /** A closed tab's log, newest first, PAGE at a time, as /activity pages an open tab's, its places by the address it had. */
  const closedLog = (n: number, upto?: number): View | undefined => {
    if (!Number.isInteger(n)) return undefined

    const entries = archive.log(n)
    const tab = entries && archive.closed().find((t) => t.n === n)
    const base = `${CLOSED}/${n}`
    const read = tab && activityView(entries, { at: (m) => (m === n ? `/tabs/${n}` : undefined) }, upto)

    if (!tab || !read) return undefined

    const { earlier, ...rest } = read

    return {
      ...rest,
      at: upto === undefined ? base : `${base}/${upto}`,
      title: tab.title ?? tab.surface,
      about: `the log of the ${tab.surface} tab ${n}, closed by the ${tab.by} at ${stamp(tab.closed)}, read only, newest first; at is the path it had in the tab`,
      ...(earlier !== undefined && { earlier: { at: `${base}/${String((earlier as { at: string }).at).split("/").at(-1)}` } }),
    }
  }
  /**
   * A tab as the desktop lists it: its surface's title, actions and facts at /, the paths whole; or why it is broken. Its
   * actions are each path's they are offered at, with what each takes: its own, and the actions its rows offer at their own
   * paths as one pattern, so the agent acts on any of them from what / told it, without a read.
   */
  const said = (tab: Tab): { title?: string; actions?: Offered[]; facts?: Json; broken?: string } => {
    const seen = shown(tab, "/")

    if ("broken" in seen) return { broken: seen.broken }

    const { title, ...rest } = seen.ok ?? {}
    const address = addressOf(tab)
    // The tab's view at / is read once, here: a row's actions are read at its own path alone, never through / again.
    const at = (path: string) => {
      const there = path === "/" ? seen : attempt(tab, (s) => s.view(tab.model, path))

      return there ? offers(there.ok) : []
    }
    const own = offers(rest)
    const rows = placed(revealed(rest)).flatMap((list) => {
      const p = patterned(list, at)

      return p ? [{ at: address + p.at, offers: p.offers }] : []
    })
    const actions: Offered[] = [...(own.length ? [{ at: address, offers: own }] : []), ...rows]

    return { ...(typeof title === "string" && { title }), ...(actions.length && { actions }), facts: facts(whole(rest, addressOf(tab))) }
  }
  /** A call into a tab, or its refusal with why: where its surface cannot show the call's path, or fails on the call itself. */
  const called = (tab: Tab, call: Call, model: ShellModel): Update<ShellModel, ShellCommand> => {
    const seen = shown(tab, call.path)

    if ("broken" in seen) return { refused: seen.broken }
    try {
      return wrapped(tab, held.get(tab.surface)!.update(tab.model, call), model, { actor: call.actor })
    } catch (error) {
      return { refused: `tab ${tab.n} is unchanged: its ${tab.surface} surface fails on ${call.handle} (${message(error)}); fix the surface's code` }
    }
  }
  /** A tab's notice as the shell gives it: its path whole, its surface named, and a highlight kept so. */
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
  /** A tab's update as the shell's; its commands are `from` whoever caused it, the caller or the world's hearer. */
  const wrapped = (tab: Tab, result: Update<unknown, unknown>, model: ShellModel, from: Origin): Update<ShellModel, ShellCommand> =>
    "refused" in result
      ? result
      : {
          model: { ...model, tabs: model.tabs.map((t) => (t.n === tab.n ? { ...t, model: result.model } : t)) },
          commands: (result.commands ?? []).map((command) => ({ n: tab.n, surface: tab.surface, command, ...from })),
          ...(result.notices?.length && { notices: result.notices.map((notice) => noticed(tab, notice)) }),
          ...(result.quiet && { quiet: true as const }),
        }
  /** Whose a command's events are: the caller's who started it, unless it is a session command, whose are the world's, heard by it. */
  const origin = (c: ShellCommand): Origin => {
    if (c.kind === "create-surface" || c.kind === "rename-surface" || c.kind === "delete-surface") {
      return c.actor !== undefined ? { actor: c.actor } : { heard: c.kind }
    }
    const kind = (c.command as { kind?: unknown } | undefined)?.kind
    let session = false

    try {
      session = held.get(c.surface)?.session?.(c.command) ?? false
    } catch {}

    return c.actor !== undefined && !session ? { actor: c.actor } : { heard: c.heard ?? (typeof kind === "string" ? kind : "command") }
  }
  /** A message's next model and what it gives, before its activity is kept. */
  const step = (model: ShellModel, message: Call | ShellEvent): Update<ShellModel, ShellCommand> => {
    if (message.kind === "call") {
      const at = addressed(message.path)

      if (!at) return desktop.update(model, message)

      const tab = tabAt(model, at)

      if (!tab) return { refused: gone(model, message.path) ?? `nothing at ${message.path}` }

      return called(tab, { ...message, path: at.path }, model)
    }

    if (message.kind === "surface-created") {
      return {
        model: { ...model },
        notices: [{ text: `Created surface ${message.name}`, highlight: true }],
      }
    }
    if (message.kind === "surface-renamed") {
      const tabs = model.tabs.map((t) => (t.surface === message.from ? { ...t, surface: message.to } : t))

      return {
        model: { ...model, tabs },
        notices: [{ text: `Renamed ${message.from} to ${message.to}`, highlight: true }],
      }
    }
    if (message.kind === "surface-deleted") {
      const tabs = model.tabs.filter((t) => t.surface !== message.name)
      const verb = message.removedFiles ? "Deleted surface" : "Unregistered external surface"

      return {
        model: { ...model, tabs },
        notices: [{ text: `${verb} ${message.name}`, highlight: true }],
      }
    }
    if (message.kind === "surface-failed") {
      return {
        model: { ...model },
        notices: [{ text: message.why, highlight: true }],
      }
    }

    const tab = model.tabs.find((t) => t.n === message.n)

    // An event for a closed tab arrives late and lands nowhere.
    if (!tab) return { model }

    const result = attempt(tab, (s) => s.update(tab.model, message.event))

    // An event for a broken tab, or one its surface fails on, lands nowhere, as for a closed one.
    return !result ? { model } : wrapped(tab, result.ok, model, originOf(message))
  }

  return surface<ShellModel, ShellEvent, ShellCommand>({
    description: "The project's surfaces, each opened as a tab",
    init: () => ({ tabs: [], next: 1 }),
    restore(saved): ShellModel {
      const kept = saved as { tabs?: { n: number; surface?: string; util?: string; model: unknown; named?: unknown; opened?: unknown }[]; next?: number } | undefined
      const opened = (t: { opened?: unknown }) => (typeof t.opened === "number" ? { opened: t.opened } : {})

      if (!kept || !Array.isArray(kept.tabs) || typeof kept.next !== "number") throw new Error("saved shell state has no tabs and next number")

      const activity = restored((saved as { activity?: unknown }).activity)
      const closed = (saved as { closed?: unknown }).closed
      const tabs = kept.tabs.flatMap((t): Tab[] => {
          const name = t.surface ?? (t.util === PICKER ? undefined : t.util)
          const s = name === undefined ? undefined : held.get(name)

          if (name !== undefined && unloaded.has(name) && t.model !== undefined)
            return [{ n: t.n, surface: name, model: t.model, broken: `tab ${t.n} is broken: ${unloadable(name)}, with the state the tab keeps`, ...opened(t) }]
          // A tab with no model holds nothing, and one whose surface is gone has nothing to show it.
          if (name === undefined || !s || t.model === undefined) return []
          try {
            return [{ n: t.n, surface: name, model: s.restore ? s.restore(t.model) : t.model, ...(t.named === true && { named: true as const }), ...opened(t) }]
          } catch (error) {
            const broken = unrestored({ n: t.n, surface: name, model: t.model }, error)

            return [{ n: t.n, surface: name, model: t.model, broken, ...(t.named === true && { named: true as const }), ...opened(t) }]
          }
        })
      // State kept before tabs held names: each surface's oldest tab holds its name.
      const named = new Set(tabs.filter((t) => t.named).map((t) => t.surface))

      return {
        next: kept.next,
        // Entries of a tab closed before entries went with their tab, or not restored, go now.
        activity: without(activity, (n) => !tabs.some((t) => t.n === n)),
        ...(Array.isArray(closed) && {
        closed: closed
          .filter(isClosed)
          .slice(-REMEMBERED)
          .map(({ title, ...c }) => ({ ...c, ...(typeof title === "string" && { title }) })),
      }),
        tabs: tabs.map((t) => (t.named || named.has(t.surface) || !named.add(t.surface) ? t : { ...t, named: true as const })),
      }
    },
    start: (model) =>
      model.tabs.flatMap((tab) => {
        const started = attempt(tab, (s) => s.start?.(tab.model) ?? [])

        return !started ? [] : started.ok.map((command: unknown) => ({ n: tab.n, surface: tab.surface, command }))
      }),
    working: (model) => model.tabs.some((tab) => !!attempt(tab, (s) => s.working?.(tab.model) ?? false)?.ok),
    session: (c) => (c.kind === "create-surface" || c.kind === "rename-surface" || c.kind === "delete-surface" ? false : (held.get(c.surface)?.session?.(c.command) ?? false)),
    // Every commit is kept as activity, at the message's time, or the last known where it carries none; its places by tab
    // number, which names one tab alone, as the address a name gives moves to the next tab of the surface.
    update(model, message) {
      const result = step(model, message)

      // A quiet commit is the page's own bookkeeping, no activity: as what waits for the agent, it is no one's doing. An
      // event that landed nowhere, for a closed or broken tab, is none either.
      if ("refused" in result || result.quiet || (message.kind !== "call" && result.model === model)) return result

      const log = model.activity ?? []
      const when = message.t ?? log.at(-1)?.when ?? 0
      const stamped = timed(model, result.model, when)
      const numbered: Call | ShellEvent =
        message.kind !== "call"
          ? message
          : {
              ...message,
              path: kept(model, message.path),
              ...(message.handle === "show" && typeof message.args.at === "string" && { args: { ...message.args, at: kept(model, message.args.at) } }),
            }
      const notices = result.notices?.map((n) => (typeof n === "string" || typeof n.at !== "string" ? n : { ...n, at: kept(model, n.at) }))
      // An event of the world that changed nothing in its tab and said nothing is no action, as a watcher hearing the
      // surface's own write comes back to what the tab holds.
      const echo = message.kind === "tab" && message.actor === undefined && !notices?.length && same(model, result.model, message.n)
      const line = echo || (numbered.kind !== "call" && numbered.kind !== "tab") ? undefined : entryOf(model, numbered, when, notices)
      // A closed tab's entries go with it, once its own line is kept: that line is the newest, so numbers never repeat.
      const gone = (n: number) => model.tabs.some((t) => t.n === n) && !result.model.tabs.some((t) => t.n === n)
      const activity = without(record(log, line), gone)

      return !line && activity.length === log.length && stamped === result.model ? result : { ...result, model: { ...stamped, activity } }
    },
    // A refused call is kept as activity too, with why; nothing else of the model changes.
    refused(model, call, reason) {
      const log = model.activity ?? []
      const line = refusalOf(model, { ...call, path: kept(model, call.path) }, call.t ?? log.at(-1)?.when ?? 0, reason)

      return line && { ...model, activity: record(log, line) }
    },
    absent: (model, path) => gone(model, path),
    view(model, path, actor): View | undefined {
      const at = addressed(path)

      if (!at) {
        const home = desktop.view(model, path)

        if (!home || path !== "/") return home

        const person = actor !== undefined && isPerson(actor)
        const { title, ...all } = home
        const { show: _, ...rest } = all
        const tabs = (home.tabs as View[]).map((row, i) => ({ ...row, ...said(model.tabs[i]!) }))
        const surfacesList = person
          ? (home.surfaces as View[]).map((row) => {
              const icon = typeof row.name === "string" ? held.get(row.name)?.icon : undefined

              return icon ? { ...row, icon } : row
            })
          : home.surfaces
        const root = { title, ...(person ? rest : all), surfaces: surfacesList, tabs }

        // A tab's detail stays marked only in the agent's present, which counts it; the person reads it as it is.
        return person ? revealed(root) : root
      }

      const tab = tabAt(model, at)

      if (!tab) return undefined

      const seen = shown(tab, at.path)

      // At its own path a tab is read whole, its detail as ordinary values.
      return "broken" in seen ? { at: `${addressOf(tab)}${at.path === "/" ? "" : at.path}`, broken: seen.broken } : revealed(whole(seen.ok, addressOf(tab)))
    },
    run: async (c, send, signal) => {
      const from = origin(c)

      if (c.kind === "create-surface") {
        if (!lifecycle) throw new Error("surface creation is not configured for this shell")
        const created = await lifecycle.create(c.name)

        held.set(c.name, created)
        unloaded.delete(c.name)
        send({ kind: "surface-created", name: c.name, t: Date.now(), ...from })

        return
      }
      if (c.kind === "rename-surface") {
        if (!lifecycle?.rename) throw new Error("surface renaming is not configured for this shell")
        const renamed = await lifecycle.rename(c.from, c.to)

        held.delete(c.from)
        unloaded.delete(c.from)
        held.set(c.to, renamed)
        unloaded.delete(c.to)
        send({ kind: "surface-renamed", from: c.from, to: c.to, t: Date.now(), ...from })

        return
      }
      if (c.kind === "delete-surface") {
        if (!lifecycle) throw new Error("surface deletion is not configured for this shell")
        const { removedFiles } = await lifecycle.delete(c.name)

        held.delete(c.name)
        unloaded.delete(c.name)
        send({ kind: "surface-deleted", name: c.name, removedFiles, t: Date.now(), ...from })

        return
      }

      return held.get(c.surface)!.run(c.command, (event: { kind: string }) => send({ kind: "tab", n: c.n, event, t: Date.now(), ...from }), signal)
    },
    failed: (c, error) =>
      c.kind === "create-surface" || c.kind === "rename-surface" || c.kind === "delete-surface"
        ? { kind: "surface-failed", why: error, t: Date.now(), ...origin(c) }
        : { kind: "tab", n: c.n, event: held.get(c.surface)!.failed(c.command, error), t: Date.now(), ...origin(c) },
  })
}
