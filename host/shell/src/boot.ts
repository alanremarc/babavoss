// What the shell's page shows first, so the door gives it with the html (the door's boot island): the shell at /, its
// tabs and where the agent brought the person; and, where the page is a tab's, that tab's view at its / and at its route;
// where it is one of the root's own places, that place's view.
import { inPlace } from "../../runtime/places.ts"
import { addressed } from "./shell.ts"

/** The paths whose views the page at `path` needs in its first frame: a tab's by the address the path names it by. */
export function bootPaths(path: string): string[] {
  if (inPlace(path)) return ["/", path]

  const tab = addressed(path)
  const address = tab && `/${tab.name}`

  return ["/", ...(address ? [address, ...(tab.path !== "/" ? [address + tab.path] : [])] : [])]
}
