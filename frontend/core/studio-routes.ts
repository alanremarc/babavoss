// The places of Studio: what each shows, the folder it is about, whose settings are open over it, and the link of a baba

import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"

/** A baba's place is its id, whatever its link says. The pages of Studio stand under `/-/`. */
export type StudioRoute =
  | { readonly kind: "palette" }
  | { readonly kind: "audit" }
  | { readonly kind: "tool"; readonly tool: string }
  | { readonly kind: "tool-audit"; readonly tool: string }
  | { readonly kind: "baba"; readonly babaId: string }

export const AUDIT = "/-/audit"
export const SETTINGS = "/-/settings"

export function babaPlace(babaId: string): string {
  return `/${encodeURIComponent(babaId)}`
}

export function toolPlace(tool: string, view: "" | "/audit" | "/settings" = ""): string {
  return `/-/tools/${encodeURIComponent(tool)}${view}`
}

/** A place without the folder it is about. */
export function pathOfPlace(place: string): string {
  return place.split("?")[0] || "/"
}

/** The folder a place is about. Null when it names none. */
export function folderOf(place: string): string | null {
  return new URLSearchParams(place.split("?")[1] ?? "").get("folder") || null
}

/** The same place, about a folder. */
export function placeIn(place: string, folder: string | null): string {
  const path = pathOfPlace(place)

  return folder ? `${path}?folder=${encodeURIComponent(folder).replaceAll("%2F", "/")}` : path
}

const partsOf = (place: string): readonly string[] => pathOfPlace(place).split("/").filter(Boolean)

const isToolPlace = (place: string): boolean => place.startsWith("/-/tools/")

/**
 * The place that `to` leads to from another one. The pages of a tool are those of one folder's tool, so moving
 * between them, and up from them, stays with that folder.
 */
export function placeFrom(from: string, to: string): string {
  const path = pathOfPlace(to)
  const stays = isToolPlace(from) && (isToolPlace(path) || path === "/")

  return placeIn(path, folderOf(to) ?? (stays ? folderOf(from) : null))
}

/** The path of an address the voss gave, for a link inside this Studio. */
export function pathOfUrl(url: string): string {
  return new URL(url, "http://localhost").pathname
}

/** The link of a baba as the voss writes it: its name, or its id where the name cannot be one. */
export function linkOf(baba: Pick<ApiBabaSummary, "babaId" | "studioUrl">): string {
  const path = pathOfUrl(baba.studioUrl)

  return path === "/" ? babaPlace(baba.babaId) : path
}

/** The place a link leads to: a baba's name becomes its id. Null for a name that no baba has. */
export function placeOfLink(link: string, babas: readonly Pick<ApiBabaSummary, "babaId" | "studioUrl">[]): string | null {
  const [word, ...more] = partsOf(link)
  if (!word || word === "-") {
    return placeIn(link, folderOf(link))
  }
  const name = decodeURIComponent(word).toLowerCase()
  const baba = more.length > 0 ? undefined : (babas.find((b) => decodeURIComponent(linkOf(b)) === `/${name}`) ?? babas.find((b) => b.babaId === name))

  return baba ? babaPlace(baba.babaId) : null
}

export function parseRoute(place: string): StudioRoute {
  const [first, section, name, view, ...more] = partsOf(place)
  if (first && first !== "-") {
    return { kind: "baba", babaId: decodeURIComponent(first) }
  }
  if (section === "tools" && name) {
    return { kind: view === "audit" && more.length === 0 ? "tool-audit" : "tool", tool: decodeURIComponent(name) }
  }

  return { kind: section === "audit" && !name ? "audit" : "palette" }
}

/** The page a route shows. */
export type PageScope =
  | { readonly kind: "voss"; readonly view: "audit" }
  | { readonly kind: "tool"; readonly toolSlug: string; readonly view: "promptware" | "audit" }

/** Null for a baba, and where nothing is in view. */
export function pageOf(route: StudioRoute): PageScope | null {
  switch (route.kind) {
    case "audit":
      return { kind: "voss", view: "audit" }
    case "tool-audit":
      return { kind: "tool", toolSlug: route.tool, view: "audit" }
    case "tool":
      return { kind: "tool", toolSlug: route.tool, view: "promptware" }
    default:
      return null
  }
}

/** Whose settings: Studio's own (`null` tool), or one tool's. */
export interface SettingsScope {
  readonly tool: string | null
}

/** Whose settings a place asks for, if any. */
export function settingsScopeOf(place: string): SettingsScope | null {
  if (pathOfPlace(place) === SETTINGS) {
    return { tool: null }
  }
  const [, , name, view, ...more] = partsOf(place)

  return isToolPlace(place) && view === "settings" && more.length === 0 ? { tool: decodeURIComponent(name!) } : null
}
