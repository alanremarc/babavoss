// The person's settings and where they are kept: one JSON file of theirs, beside every session, project and browser, in
// the person's home, ~/.baba/settings.json. BABAVOSS_HOME is not it, since a project's root keeps its sessions in the
// project; BABAVOSS_SETTINGS names another file, as the specs do so the person's is never touched. The file is read
// tolerantly: none, or one that is not JSON, is the defaults, and what it holds that the settings do not know is kept as it
// was when they are written, whole or not at all. The file is the truth: the baba skill's baba mirrors and writes it, and
// the host repaints every shell when it changes, both through `watchSettings`.
import { mkdirSync, readFileSync, watch, type FSWatcher } from "node:fs"
import { basename, dirname } from "node:path"
import { settingsAt } from "../host/runtime/provision.ts"
import { writeJsonFile } from "../host/runtime/state/json-file.ts"
import { settingsOf, type Settings } from "../ui/conventions.ts"

export {
  choiceOf,
  DEFAULTS,
  isChoice,
  isMode,
  MODES,
  nameOf,
  numbersOf,
  PREFERENCE_NAMES,
  PREFERENCES,
  settingsOf,
  type Appearance,
  type Choice,
  type Preference,
  type Preferences,
  type Settings,
} from "../ui/conventions.ts"
export { PRESETS, type PresetId, type Theme } from "../ui/kit/theme.ts"
export { VERSION } from "../host/runtime/update.ts"

export type Env = Readonly<Record<string, string | undefined>>

/** The person's settings file. */
export const settingsFile = (env: Env = process.env): string => env.BABAVOSS_SETTINGS || settingsAt()

/** What the file holds as it is, or nothing where there is no file or it is not a JSON object. */
export function kept(file: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(readFileSync(file, "utf8"))

    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** The settings the file says, the defaults for what it does not. */
export const readSettings = (file: string): Settings => settingsOf(kept(file))

/** Writes the settings over what the file holds, keeping what else it holds; `durable: false` for a passing one, as a drag's. */
export function writeSettings(file: string, settings: Settings, { durable = true }: { durable?: boolean } = {}): void {
  writeJsonFile(file, { ...kept(file), ...settings }, { durable })
}

/** How long a burst of changes to the file is gathered before it is told once. */
const GATHER_MS = 30

/**
 * Tells `changed` the settings each time the file says other ones than it last did, by whoever writes it: a page, an agent,
 * another session, a hand. Watches the file's folder, since a whole write renames a new file in. Returns the stop.
 */
export function watchSettings(file: string, changed: (settings: Settings) => void): () => void {
  let last = JSON.stringify(readSettings(file))
  let timer: ReturnType<typeof setTimeout> | undefined
  let watcher: FSWatcher | undefined
  const tell = () => {
    timer = undefined

    const now = readSettings(file)
    const text = JSON.stringify(now)

    if (text === last) return
    last = text
    changed(now)
  }

  try {
    mkdirSync(dirname(file), { recursive: true })
    watcher = watch(dirname(file), (_, name) => {
      if (name !== basename(file)) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(tell, GATHER_MS)
    })
    watcher.on("error", () => watcher?.close())
  } catch {}

  return () => {
    if (timer) clearTimeout(timer)
    watcher?.close()
  }
}
