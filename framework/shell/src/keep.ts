// How the shell's model is persisted in its session state directory: shell.json for open tab metadata, next counter,
// and recently closed tabs; tabs/N/state.json for each open tab's model (written only when changed, removed on close).
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { readJsonFile, writeTextFile } from "../../core/state/json-file.ts"
import type { Ports } from "../../core/surface/run.ts"
import type { ShellModel, Tab } from "./surface.ts"

export const SHELL_FILE = "shell.json"
export const STATE = "state.json"

export const tabsDir = (dir: string) => join(dir, "tabs")
export const tabDir = (dir: string, n: number) => join(tabsDir(dir), String(n))

const own = { own: true }

const listed = (dir: string): string[] => {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

const ownPart = (model: ShellModel) => ({
  ...model,
  tabs: model.tabs.map(({ model: _, ...tab }) => tab),
})

/** Ports that persist the shell's model in `dir` as `shell.json` plus per-tab `tabs/N/state.json`. */
export function shellKeep(dir: string): Pick<Ports<ShellModel>, "load" | "save"> {
  const states = new Map<number, unknown>()
  const hashes = new Map<number, bigint | number>()
  let shellText: string | undefined

  return {
    load() {
      const file = join(dir, SHELL_FILE)

      if (!existsSync(file)) return undefined

      const shell = readJsonFile<Omit<ShellModel, "tabs"> & { tabs?: Omit<Tab, "model">[] }>(file)
      const metas = Array.isArray(shell?.tabs) ? shell.tabs : []
      const open = new Set(metas.map((t) => t.n))

      for (const name of listed(tabsDir(dir))) {
        if (!open.has(Number(name))) rmSync(join(tabsDir(dir), name), { recursive: true, force: true })
      }

      const tabs = metas.map((t) => {
        let text: string | undefined

        try {
          text = readFileSync(join(tabDir(dir, t.n), STATE), "utf8")
        } catch {}

        const model: unknown = text === undefined ? undefined : JSON.parse(text)

        if (text !== undefined) hashes.set(t.n, Bun.hash(JSON.stringify(model ?? null, null, 2)))
        states.set(t.n, model)

        return { ...t, model }
      })

      shellText = JSON.stringify(shell)

      return { model: { ...shell, tabs } }
    },
    save({ model }) {
      for (const tab of model.tabs) {
        if (states.has(tab.n) && states.get(tab.n) === tab.model) continue

        const text = JSON.stringify(tab.model ?? null, null, 2)
        const hash = Bun.hash(text)

        if (hashes.get(tab.n) !== hash) writeTextFile(join(tabDir(dir, tab.n), STATE), text, own)
        states.set(tab.n, tab.model)
        hashes.set(tab.n, hash)
      }

      const open = new Set(model.tabs.map((t) => t.n))

      for (const n of [...states.keys()]) {
        if (!open.has(n)) {
          rmSync(tabDir(dir, n), { recursive: true, force: true })
          states.delete(n)
          hashes.delete(n)
        }
      }

      const text = JSON.stringify(ownPart(model))

      if (text !== shellText) {
        writeTextFile(join(dir, SHELL_FILE), text, own)
        shellText = text
      }
    },
  }
}

/** Root persistence wiring for the shell. */
export const shellState = () => ({
  keep: (dir: string) => shellKeep(dir),
})
