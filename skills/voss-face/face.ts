// Keep the state of one thread in its folder: the composition of its face, its live widgets and anything else.
import { spawnSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { allSteps, composition, members, readCanvas, readSource, validId, validThread } from "./babas/face/model.ts"
import type { Canvas, Item, Leaf, Step, StepState, Widget } from "./babas/face/model.ts"

export * from "./babas/face/model.ts"

/** One place for the faces of all projects: the checkout of Voss this skill belongs to. An installed copy uses the project. */
function home() {
  const { stdout } = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: import.meta.dirname,
    encoding: "utf8",
  })
  const root = dirname((stdout ?? "").trim())
  return existsSync(join(root, "skills/voss-face/face.ts")) ? root : process.cwd()
}

function folder(root: string, thread: string) {
  for (const part of [".local", "threads", thread]) {
    root = join(root, part)
    if (!lstatSync(root, { throwIfNoEntry: false })) mkdirSync(root, { mode: 0o700 })
    if (!lstatSync(root).isDirectory()) throw Error("Expected a project directory at " + root)
  }
  return root
}

// A second writer cannot read a half-written revision or silently replace a concurrent edit.
function write<T>(path: string, change: () => T) {
  const temp = path + ".pending"
  writeFileSync(temp, "", { flag: "wx", mode: 0o600 })
  try {
    const next = change()
    const json = JSON.stringify(next) + "\n"
    if (Buffer.byteLength(json) > 1 << 20) throw Error("A document takes up to 1 MiB")
    writeFileSync(temp, json)
    renameSync(temp, path)
    return next
  } catch (error) {
    unlinkSync(temp)
    throw error
  }
}

function edit(widgets: Widget[], change: (w: Widget) => Widget | undefined) {
  const next: Widget[] = []
  for (const w of widgets) {
    const root = change(w)
    if (!root) continue
    if (root === w && "items" in root) {
      const items: Item[] = []
      for (const item of root.items) {
        const updated = change(item)
        if (!updated) continue
        if ("items" in updated) throw Error("A group cannot contain another group")
        items.push(updated)
      }
      if (items.length) next.push({ ...root, items })
    } else next.push(root)
  }
  return next
}

/** The face of this conversation, or of the one named. */
export function face(thread = process.env.T3CODE_THREAD_ID ?? "", root = home()) {
  if (!validThread(thread)) throw Error("Pass the ID of this thread")
  const dir = folder(root, thread)
  // Voss calls a checkout "project" when its folder has no name that fits an address.
  const project = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(basename(root)) ? basename(root) : "project"
  function at(name: string) {
    if (!validId(name)) throw Error("Invalid name " + name)
    return join(dir, name + ".json")
  }
  const path = join(dir, composition + ".json")
  function load(path: string): unknown {
    const info = lstatSync(path, { throwIfNoEntry: false })
    if (!info) return null
    if (!info.isFile() || info.size > 1 << 20) throw Error("Invalid file " + path)
    return JSON.parse(readFileSync(path, "utf8"))
  }
  function read(): Canvas | null {
    const raw = load(path)
    return raw === null ? null : readCanvas(raw, thread)
  }
  function commit(change: (c: Canvas) => Pick<Canvas, "widgets" | "focus" | "title">) {
    return write(path, () => {
      const old = read() ?? { format: 1, thread, revision: 0, widgets: [] }
      return readCanvas({ format: 1, thread, title: old.title, revision: old.revision + 1, ...change(old) }, thread)
    })
  }
  function alter(id: string, replacement?: Widget | string) {
    return commit(({ widgets, focus }) => {
      if (!members(widgets).some((w) => w.id === id)) throw Error("Unknown widget " + id)
      const next = edit(widgets, (w) => {
        if (w.id !== id) {
          if ("items" in w && w.items.some((child) => child.id === id)) return w
          return w.life === "turn" ? undefined : w
        }
        if (typeof replacement !== "string") return replacement
        if (!("body" in w)) throw Error("Expected a widget with a body")
        return { ...w, body: replacement }
      })
      return { widgets: next, focus: members(next).some((w) => w.id === focus) ? focus : undefined }
    })
  }
  return {
    /** Its address in Voss, after the origin. */
    url: `/${project}/face?thread=${thread}`,
    read,
    compose(first?: Widget | string, ...rest: Widget[]) {
      const title = typeof first === "string" ? first : undefined
      const widgets = first && typeof first !== "string" ? [first, ...rest] : rest
      return commit((old) => {
        const ids = new Set(members(widgets).map((w) => w.id))
        const keep: Widget[] = []
        for (const w of old.widgets) {
          if (ids.has(w.id) || w.life === "turn") continue
          if ("items" in w) {
            const items = w.items.filter(
              (item) => !ids.has(item.id) && item.life !== "turn" && (item.life === "keep" || w.life === "keep")
            )
            if (items.length) keep.push({ ...w, items })
          } else if (w.life === "keep") keep.push(w)
        }
        return { title, widgets: [...widgets, ...keep] }
      })
    },
    update(id: string, next: Widget | string) {
      if (typeof next !== "string" && next.id !== id) throw Error("Keep the widget ID")
      return alter(id, next)
    },
    dismiss(id: string) {
      return alter(id)
    },
    focus(id?: string) {
      return commit(({ widgets }) => ({ widgets, focus: id }))
    },
    /** Fills the `source` of the same ID. */
    publish(item: Leaf) {
      return write(at(item.id), () => readSource(item, item.id))
    },
    /** Moves steps of a published agenda, such as `{ host: "done", face: "now" }`. `null` puts a step ahead again. */
    steps(id: string, changes: Record<string, StepState | Partial<Omit<Step, "id" | "steps">> | null>) {
      return write(at(id), () => {
        const old = load(at(id))
        const plan = old === null ? undefined : readSource(old, id)
        if (plan?.kind !== "agenda") throw Error("No published agenda " + id)
        const known = new Set(allSteps(plan.steps).map((s) => s.id))
        const unknown = Object.keys(changes).filter((key) => !known.has(key))
        if (unknown.length) throw Error("No step " + unknown.join(", "))
        const change = (s: Step): Step => {
          const next = changes[s.id]
          const moved = next === null ? { state: undefined } : typeof next === "string" ? { state: next } : next
          return { ...s, ...moved, ...(s.steps && { steps: s.steps.map(change) }) }
        }
        return readSource({ ...plan, steps: plan.steps.map(change) }, id)
      })
    },
    /** Anything else worth having on the next turn, or for a baba of this thread. */
    keep(name: string, value: unknown) {
      return write(at(name), () => value)
    },
    recall: (name: string) => load(at(name)),
  }
}
