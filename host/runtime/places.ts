// The root skill and the root's own places, written once: the host routes by them, the shell's page stands in them, and
// a baba cannot take their names. Pure, so the page reads the same list the host serves.

/** The root skill, `babavoss`, whose baba is the shell: it serves the root's own places, in every project the package's own. */
export const OWN_SKILL = "babavoss"

/** The root's own places: routes of the root skill's baba, which stand at the same paths of the root. */
export const PLACES = [
  { at: "/skills", title: "Skills" },
  { at: "/settings", title: "Settings" },
] as const

/** Whether a path is in one of the root's own places. */
export const inPlace = (path: string) => PLACES.some((place) => path === place.at || path.startsWith(`${place.at}/`))
