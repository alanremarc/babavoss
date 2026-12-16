// JSON files, and text, written whole or not at all.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs"
import { basename, dirname, join } from "node:path"

/** A JSON file's value; undefined when there is no file (or on read/parse error when `tolerant` is true). */
export function readJsonFile<T>(path: string, { tolerant = false } = {}): T | undefined {
  let text: string

  try {
    text = readFileSync(path, "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" || tolerant) return undefined
    throw error
  }
  try {
    return JSON.parse(text) as T
  } catch (error) {
    if (tolerant) return undefined
    throw error
  }
}

/** How a file is written: `own`, readable by its owner alone; `durable: false`, not flushed to disk before it is renamed in. */
export type Writing = { own?: boolean; durable?: boolean }

/**
 * A temporary file in the same directory, flushed, then renamed over the target. `own`: the file, and the directories made
 * for it, readable by their owner alone, as a session's state is. `durable: false`: renamed in without waiting for the
 * disk, for what may be lost to a power cut, never half-written: a crash of the process leaves the file whole.
 */
export function writeJsonFile(path: string, value: unknown, { own = false, durable = true }: Writing = {}): void {
  writeTextFile(path, JSON.stringify(value, null, 2), { own, durable })
}

/** Text written whole or not at all, as writeJsonFile writes. */
export function writeTextFile(path: string, text: string, { own = false, durable = true }: Writing = {}): void {
  const dir = dirname(path)
  const temporary = join(dir, `.${basename(path)}.${crypto.randomUUID()}.tmp`)

  mkdirSync(dir, { recursive: true, ...(own && { mode: 0o700 }) })
  try {
    const fd = openSync(temporary, "w", own ? 0o600 : 0o666)

    try {
      writeSync(fd, text)
      if (durable) fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temporary, path)
  } finally {
    rmSync(temporary, { force: true })
  }
}
