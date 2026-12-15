// How the shell's model is persisted in its session state directory: shell.json for open tab metadata, next counter,
// and recently closed tabs; members.json for the session's members and their mail, apart so a tab write does not
// rewrite the mail; decisions.json for the decisions put to the person, apart so neither mail nor a tab write rewrites
// their exhibits; tabs/N/state.json only for in-process tabs with a non-null model (supervised external tabs
// persist their own model under surfaces/<name>/model.json and write only shell.json here).
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { readJsonFile, writeTextFile } from "../../runtime/state/json-file.ts"
import type { Ports } from "../../core/surface/run.ts"
import { alone } from "./members.ts"
import type { ShellModel, Tab } from "./surface.ts"

export const SHELL_FILE = "shell.json"
export const MEMBERS_FILE = "members.json"
export const DECISIONS_FILE = "decisions.json"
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

const ownPart = ({ members: _, messages: __, decisions: ___, ...model }: ShellModel) => ({
  ...model,
  tabs: model.tabs.map(({ model: _, ...tab }) => tab),
})
const decisionsPart = (decisions: ShellModel["decisions"]) => JSON.stringify({ decisions })
const rosterPart = (model: Pick<ShellModel, "members" | "messages">) => JSON.stringify({ members: model.members, messages: model.messages })

/** Ports that persist the shell's model in `dir` as `shell.json` plus per-tab `tabs/N/state.json` for in-process tabs. */
export function shellKeep(dir: string): Pick<Ports<ShellModel>, "load" | "save"> {
  const states = new Map<number, unknown>()
  const hashes = new Map<number, bigint | number>()
  let shellText: string | undefined
  // A session with root alone writes no members.json: there is nothing of its own to keep.
  let rosterText = rosterPart(alone())
  // Decisions are read again only when they are another list, so a write elsewhere never reads the exhibits; and written
  // only when they read otherwise, so a session that raised none writes no decisions.json, and a restored one rewrites none.
  let decisions: ShellModel["decisions"] | undefined
  let decisionsText = decisionsPart([])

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

        // Supervised external tabs omit tabs/N/state.json and restore with null; in-process tabs parse their saved model.
        const model: unknown = text === undefined ? null : JSON.parse(text)

        if (text !== undefined) hashes.set(t.n, Bun.hash(JSON.stringify(model ?? null, null, 2)))
        states.set(t.n, model)

        return { ...t, model }
      })

      shellText = JSON.stringify(shell)

      const roster = existsSync(join(dir, MEMBERS_FILE)) ? readJsonFile<Pick<ShellModel, "members" | "messages">>(join(dir, MEMBERS_FILE)) : undefined

      if (roster) rosterText = JSON.stringify(roster)

      const decided = existsSync(join(dir, DECISIONS_FILE)) ? readJsonFile<Pick<ShellModel, "decisions">>(join(dir, DECISIONS_FILE)) : undefined

      if (decided) decisionsText = JSON.stringify(decided)

      return { model: { ...shell, ...roster, ...decided, tabs } }
    },
    save({ model }) {
      for (const tab of model.tabs) {
        if (tab.model === null || tab.model === undefined) {
          states.set(tab.n, tab.model)
          continue
        }
        if (states.has(tab.n) && states.get(tab.n) === tab.model) continue

        const text = JSON.stringify(tab.model, null, 2)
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

      const roster = rosterPart(model)

      if (roster !== rosterText) {
        writeTextFile(join(dir, MEMBERS_FILE), roster, own)
        rosterText = roster
      }

      if (model.decisions !== decisions) {
        const text = decisionsPart(model.decisions)

        if (text !== decisionsText) writeTextFile(join(dir, DECISIONS_FILE), text, own)
        decisions = model.decisions
        decisionsText = text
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
