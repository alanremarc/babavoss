// The microscope's pref keys, named for its place, /skills: each carries over, the first time it is read, a person's value
// kept under its name from before the move into the root skill (`salience.*`).
import { readPref, writePref } from "babavoss/ui"

/** The key of a /skills pref, its value carried over once from the old `salience.` key where the new one holds none. */
export const skillsPref = (name: string): string => {
  const key = `skills.${name}`

  if (readPref(key) !== null) return key

  const old = readPref(`salience.${name}`)

  if (old !== null) writePref(key, old)

  return key
}
