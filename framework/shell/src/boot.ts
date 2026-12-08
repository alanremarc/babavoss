// What the shell's page shows first, so the door gives it with the html (the door's boot island): the shell at /, its
// tabs and where the agent brought the person; and, where the page is a tab's, that tab's view at its / and at its route.
import { addressed } from "./surface.ts"
import { SETTINGS_PAGES } from "../settings/src/pages.ts"

/** The paths whose views the page at `path` needs in its first frame: a tab's by the address the path names it by. */
export function bootPaths(path: string): string[] {
  const tab = addressed(path)
  const address = tab && ("n" in tab ? `/tabs/${tab.n}` : `/${tab.name}`)
  const route = tab?.path === "/" && address === "/settings" ? SETTINGS_PAGES[0].at : tab?.path

  return ["/", ...(address ? [address, ...(route && route !== "/" ? [address + route] : [])] : [])]
}
