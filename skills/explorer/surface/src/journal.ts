// The project's memory of its filesystem, as it outlives a session: each exploration and each stroke a file of its own
// under the project's state directory (`BABAVOSS_PROJECT_STATE_DIR`), shared by every session and worktree of the
// project. A record carries its version; a write names the version it was made from and is refused where the file has
// moved on since, so a stale copy never overwrites another session's write. Written whole (temp file, rename), watched.
import { mkdirSync, readdirSync, readFileSync, renameSync, watch, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Lines, Stamp } from "./pieces.ts"

/** A place worth keeping: a path, its lines (0-0 for the whole), why in one line, and the stamp of its text at keep time. */
export type Piece = { k: number; path: string; lines: Lines; why: string; stamp?: Stamp; t: number }
/** One traced call: which tool, its arguments, its result in one line, when. */
export type Traced = { tool: string; args: string; result: string; t: number }
/** One question asked of the tree: open until answered. */
export type Exploration = { n: number; v: number; question: string; answer: string; open: boolean; pieces: Piece[]; trace: Traced[]; dropped: number; t: number }
export const STATES = ["planned", "doing", "done", "dropped"] as const
export type StrokeState = (typeof STATES)[number]
/** A change planned at the altitude of directories. */
export type Stroke = { n: number; v: number; title: string; why: string; paths: string[]; state: StrokeState; t: number }
export type Kind = "explorations" | "strokes"
export type Memory = { explorations: Exploration[]; strokes: Stroke[] }
export type Record = Exploration | Stroke

export type Store = {
  /** Every record, as the files hold them now. */
  read(): Memory
  /** Writes a record whole where the file still holds version `was` (0: no file yet); false, and nothing written, where it moved on. */
  write(kind: Kind, record: Record, was: number): boolean
  /** Calls `changed` after each burst of writes by anyone, until `signal` aborts. */
  watch(changed: () => void, signal: AbortSignal): Promise<void>
  /** Where the memory lives, as the view says it. */
  where: string
}

/** How long a burst of file events is left to end, in ms, before it is told as one change. */
const BURST_MS = 120

const json = <T>(file: string): T | undefined => {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T
  } catch {
    return undefined
  }
}
const listed = <T extends { n: number }>(dir: string): T[] => {
  try {
    return readdirSync(dir)
      .filter((name) => /^\d+\.json$/.test(name))
      .flatMap((name) => json<T>(join(dir, name)) ?? [])
      .sort((a, b) => a.n - b.n)
  } catch {
    return []
  }
}

/** The store under a directory: `explorations/N.json` and `strokes/N.json`. */
export const folder = (dir: string): Store => ({
  where: dir,
  read: () => ({ explorations: listed<Exploration>(join(dir, "explorations")), strokes: listed<Stroke>(join(dir, "strokes")) }),
  write: (kind, record, was) => {
    const file = join(dir, kind, `${record.n}.json`)

    if ((json<Record>(file)?.v ?? 0) !== was) return false
    mkdirSync(join(dir, kind), { recursive: true })
    // A name of this write alone: two writers of one file never share a temporary file, so neither tears the other's.
    const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`

    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`)
    renameSync(temporary, file)

    return true
  },
  watch: (changed, signal) =>
    new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined

      mkdirSync(dir, { recursive: true })

      const watcher = watch(dir, { recursive: true }, (_, name) => {
        if (name?.endsWith(".tmp")) return
        clearTimeout(timer)
        timer = setTimeout(changed, BURST_MS)
      })

      signal.addEventListener("abort", () => {
        clearTimeout(timer)
        watcher.close()
        resolve()
      })
    }),
})

/** A store held in memory: for a surface outside a session, and for specs, which also write as another session would. */
export const memory = (start: Partial<Memory> = {}) => {
  const held: Memory = { explorations: [], strokes: [], ...structuredClone(start) }
  const listeners = new Set<() => void>()
  const tell = () => {
    for (const listener of listeners) listener()
  }
  const put = (kind: Kind, record: Record) => {
    const list = held[kind] as Record[]

    ;(held[kind] as Record[]) = [...list.filter((one) => one.n !== record.n), structuredClone(record)].sort((a, b) => a.n - b.n)
  }
  const store: Store & { outside(kind: Kind, record: Record, heard?: boolean): void } = {
    where: "memory",
    read: () => structuredClone(held),
    write: (kind, record, was) => {
      if (((held[kind] as Record[]).find((one) => one.n === record.n)?.v ?? 0) !== was) return false
      put(kind, record)
      tell()

      return true
    },
    watch: (changed, signal) =>
      new Promise<void>((resolve) => {
        listeners.add(changed)
        signal.addEventListener("abort", () => {
          listeners.delete(changed)
          resolve()
        })
      }),
    /** A write by another session: it lands whatever this one holds, and is heard, unless `heard` is false (it lands between two looks). */
    outside: (kind, record, heard = true) => {
      put(kind, record)
      if (heard) tell()
    },
  }

  return store
}
