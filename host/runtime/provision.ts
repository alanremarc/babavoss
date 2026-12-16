// Core naming rules, reserved names, and machine-local `~/.baba/` paths.
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { OWN_SKILL, PLACES } from "./places.ts"

export const NAME = /^[a-z][a-z0-9-]*$/

/**
 * Names a baba cannot take: the root skill, `babavoss`, whose baba is the shell; its own places, `skills` and `settings`
 * (places.ts), which stand at /NAME where a tab would; the command word `baba`, which was also the root skill's name; and
 * `tribe`, its name before that.
 */
export const RESERVED = [OWN_SKILL, ...PLACES.map((place) => place.at.slice(1)), "baba", "tribe"]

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
