// Core naming rules, reserved shell paths, and machine-local `~/.baba/` paths.
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

export const NAME = /^[a-z][a-z0-9-]*$/

/** Names a surface cannot take because they collide with shell paths or the command word. */
export const RESERVED = ["baba", "tabs"]

/** Directory under `~/.baba/` holding per-session state, logs, and registries. */
export const STATE_DIR = ".state"

/** Where the person's settings live, shared across every session and project. */
export const settingsAt = (home: string = homedir()) => join(home, ".baba", "settings.json")

/** Migrates settings from an older `~/.babavoss/settings.json` to `~/.baba/settings.json` once. */
export function adoptHome(home: string = homedir()) {
  const older = join(home, ".babavoss")
  const to = settingsAt(home)

  try {
    if (existsSync(join(older, "settings.json")) && !existsSync(to)) {
      mkdirSync(dirname(to), { recursive: true })
      renameSync(join(older, "settings.json"), to)
    }
    if (existsSync(older) && !readdirSync(older).length) rmdirSync(older)
  } catch {}
}
