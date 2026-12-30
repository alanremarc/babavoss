// Mount a React baba against the host-injected SDK, keeping navigation and reads scoped to its document.
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import { move } from "../core/moves.ts"
import type { BrowserSDK, Description, Frame, Patch } from "../contracts/sdk.ts"
import type { Client, Package } from "../contracts/tools.ts"

/** The connection to Voss, for what the hooks below do not cover. */
export const voss: BrowserSDK = window.voss
/** The fields of the address. The view follows them, so Back and a copied link work. */
export function useFrame(): Frame {
  const [frame, setFrame] = useState(() => voss.frame.current())
  useLayoutEffect(() => {
    return voss.frame.subscribe(() => setFrame(voss.frame.current()))
  }, [])
  return frame
}
/** One field of the address as text, empty when it is not there. */
export function field(frame: Frame, key: string) {
  const v = frame[key]
  return typeof v === "string" ? v : ""
}
// React draws a new frame in a task of its own, which is over after the next picture of the screen.
const drawn = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)))
/** Changes fields of the address. `null` removes one. `replace` keeps a gesture such as typing out of the history. */
export function update(patch: Patch, replace = false) {
  move(voss.frame.update(patch, { replace }), drawn)
}

/** The address of this view with fields changed, for `copy`, such as a link to a row that is not open. */
export const linkTo = (patch: Patch) => voss.frame.url(patch)

/** The tools of this package, typed by their declaration: `client<typeof skill>()` with `import type skill from "../../tools/index.ts"`. */
export function client<T extends Package>() {
  const methods = (group: string) =>
    new Proxy(
      {},
      {
        get(_, method) {
          const name = group + "." + String(method)
          return Object.assign((input: unknown = {}) => call(name, input), {
            consequence: voss.skill?.consequences?.[name],
          })
        },
      }
    )
  return new Proxy({}, { get: (_, group) => methods(String(group)) }) as Client<T>
}
function call(name: string, input: unknown) {
  const { skill } = voss
  if (!skill) throw Error("Only a baba with a main.tsx has tools")
  return voss.invoke(skill.name + "." + name, input, skill.version)
}

/** Names the current view for the HUD and its pins. */
export function useDescription(frame: Frame, value: Description) {
  const serialized = JSON.stringify(value)
  useEffect(() => {
    void voss.hud.describe(JSON.parse(serialized), frame)
  }, [frame, serialized])
}

/** Texts that are typed and not saved yet. They outlive the part that shows them. */
const drafts = new Map<string, unknown>()
/** What the source said when a draft was saved. The draft stands in for it until the source says something else. */
const settled = new Map<string, string>()
/** What the source of each draft said last. A save takes a while, and the source can speak meanwhile. */
const sources = new Map<string, string>()
/** The last answers of the reads. */
const answers = new Map<string, unknown>()
/** Answers from before the last change, not read again since. The next opening must not draw them. */
const outdated = new Set<string>()
// A baba leaves the screen as a whole. Its drafts and answers wait in the tab, so the next opening draws at once.
function kept(name: string, map: Map<string, unknown>) {
  const place = "voss." + name + " " + location.pathname
  for (const [id, value] of Object.entries(JSON.parse(sessionStorage.getItem(place) ?? "{}"))) map.set(id, value)
  return (left: [string, unknown][]) => {
    try {
      if (left.length) sessionStorage.setItem(place, JSON.stringify(Object.fromEntries(left)))
      else sessionStorage.removeItem(place)
    } catch {
      // Too much for the tab. The next opening reads again.
      sessionStorage.removeItem(place)
    }
  }
}
const [keepDrafts, keepAnswers] = [kept("drafts", drafts), kept("answers", answers)]
if (drafts.size) void voss.hud.dirty(true)
window.addEventListener("pagehide", () => {
  // Drafts come first when the tab has little room.
  sessionStorage.removeItem("voss.answers " + location.pathname)
  keepDrafts([...drafts].filter(([id]) => !settled.has(id)))
  keepAnswers([...answers].filter(([name]) => !outdated.has(name)).slice(-40))
})
// Going on to another baba loses nothing here.
window.addEventListener("voss:leave", (e) => e.preventDefault())
// Closing the baba or locking Voss leaves nothing behind.
window.addEventListener("voss:forget", () => {
  drafts.clear()
  answers.clear()
})
/** Counts the saves, because a read that began before one brings what was there before it. */
let saves = 0
export interface DraftState<T> {
  /** Whether there is something to save. */
  changed: boolean
  /**
   * Call it after a save with what was saved. The draft stays until `initial` brings it back, so the old text never shows
   * in between. What was typed during the save is kept as a draft.
   */
  saved: (value: T) => void
}
/**
 * Unsaved input that stays when its part leaves the screen. Returns the value, a setter, a function that drops the
 * draft, and its state. While any draft is unsaved, Voss asks before it closes the baba.
 */
export function useDraft<T>(
  id: string,
  initial: T
): [value: T, keep: (next: T) => void, drop: () => void, state: DraftState<T>] {
  const [, redraw] = useState(0)
  const source = JSON.stringify(initial)
  sources.set(id, source)
  const waits = settled.get(id)
  // The source was read again, so it speaks for itself.
  const over = waits !== undefined && waits !== source
  useEffect(() => {
    if (!over || settled.get(id) !== waits) return
    settled.delete(id)
    drafts.delete(id)
  }, [id, over, waits])
  function told() {
    void voss.hud.dirty(drafts.size > settled.size)
    redraw((n) => n + 1)
  }
  function drop() {
    settled.delete(id)
    drafts.delete(id)
    told()
  }
  return [
    drafts.has(id) && !over ? (drafts.get(id) as T) : initial,
    (next) => {
      settled.delete(id)
      if (JSON.stringify(next) === source) drafts.delete(id)
      else drafts.set(id, next)
      told()
    },
    drop,
    {
      changed: drafts.has(id) && waits === undefined,
      saved(value) {
        // The draft of now, because the save took a while.
        if (JSON.stringify(drafts.get(id)) === JSON.stringify(value)) settled.set(id, sources.get(id) ?? source)
        saves++
        for (const name of answers.keys()) outdated.add(name)
        told()
      },
    },
  ]
}

export interface Resource<T> {
  key: string
  data?: T
  error?: string
  busy: boolean
  waiting: boolean
}
/** Reads data and reads it again when `key` changes or a watched file does. `busy` is every read, `waiting` one slow enough to show.
 * Nothing is read while `load` is missing, as in `useResource(id && (() => tools.films.read({ id })), id)`. */
export function useResource<T>(load: (() => Promise<T>) | "" | false | null | undefined, key = "default") {
  const [reload, setReload] = useState(0)
  const wanted = !!load
  // Two reads can share a key, so the text of the read tells them apart.
  const name = load ? key + " " + load : ""
  const known = () => answers.get(name) as T | undefined
  const [result, setResult] = useState<Resource<T>>(() => ({ key, data: known(), busy: wanted, waiting: false }))
  useEffect(() => {
    if (answers.has(name)) window.dispatchEvent(new Event("voss:drawn"))
  }, [])
  const read = useEffectEvent(async () => (load as () => Promise<T>)())
  const staleAt = useRef(Infinity)
  const again = useRef(false)
  const asked = useRef(0)
  const shown = useRef(0)
  const changed = useEffectEvent(() => {
    outdated.add(name)
    setReload((n) => n + 1)
  })
  useEffect(() => {
    function resume() {
      if (Date.now() >= staleAt.current) setReload((n) => n + 1)
    }
    window.addEventListener("voss:resume", resume)
    window.addEventListener("voss:changed", changed)
    return () => {
      window.removeEventListener("voss:resume", resume)
      window.removeEventListener("voss:changed", changed)
    }
  }, [])
  useEffect(() => {
    let current = true
    staleAt.current = Infinity
    if (!wanted) return setResult({ key, busy: false, waiting: false })
    setResult((old) =>
      old.key === key && old.busy
        ? old
        : { key, data: old.key === key ? old.data : known(), busy: true, waiting: false }
    )
    // Controls reflect busy immediately. Only slower reads need a visible progress label.
    const timer = setTimeout(() => setResult((old) => ({ ...old, waiting: true })), 180)
    async function fetchResource() {
      const before = saves
      const turn = ++asked.current
      try {
        const data = await read()
        // Changes that follow each other closely would otherwise hold the view back until they end.
        if (!current) {
          if (turn < shown.current || before !== saves) return
          shown.current = turn
          return setResult((old) => (old.key === key && old.busy ? { ...old, data, error: undefined } : old))
        }
        shown.current = turn
        // Once only, or a slow read beside somebody who types would never arrive.
        again.current = before !== saves && !again.current
        if (again.current) return setReload((n) => n + 1)
        staleAt.current = Date.now() + 30000
        if (name) {
          answers.delete(name)
          answers.set(name, data)
          outdated.delete(name)
        }
        setResult({ key, data, busy: false, waiting: false })
      } catch (err) {
        if (!current) return
        staleAt.current = 0
        const error = err instanceof Error ? err.message : String(err)
        setResult((old) => ({ ...old, error, busy: false, waiting: false }))
      } finally {
        clearTimeout(timer)
      }
    }
    void fetchResource()
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [key, reload, wanted])
  const state: Resource<T> = result.key === key ? result : { key, data: known(), busy: wanted, waiting: false }
  return {
    data: state.data,
    error: state.error,
    busy: state.busy,
    waiting: state.waiting,
    refresh: () => setReload((n) => n + 1),
  }
}
