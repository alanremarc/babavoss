// Addresses inside one home's tab: what a place shows, and whose settings are open over it

import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { pathOfUrl } from "./homes.ts"

/** Every place is written without the home segment: Studio adds and removes it in the browser's address. */
export type StudioRoute =
  | { readonly kind: "home" }
  | { readonly kind: "audit" }
  /** The audit of every home: the voss's own, shown from inside the home this tab shows. */
  | { readonly kind: "voss-audit" }
  | { readonly kind: "skill"; readonly skill: string }
  | { readonly kind: "skill-audit"; readonly skill: string }
  | { readonly kind: "baba"; readonly babaId: string }

export function babaPlace(babaId: string): string {
  return `/babas/${encodeURIComponent(babaId)}`
}

/** The place in a link to a baba, as the voss writes it: its name, or its id where the name leads elsewhere. */
export function linkOf(baba: Pick<ApiBabaSummary, "babaId" | "studioUrl">): string {
  const parts = pathOfUrl(baba.studioUrl).split("/").slice(2)

  return parts.length > 0 ? `/${parts.join("/")}` : babaPlace(baba.babaId)
}

/** What comes first in the place of a page. A baba with such a name is linked by its id. */
const PAGES = new Set(["babas", "skills", "audit", "settings"])

/** The place a link leads to: a baba's name becomes its id. Null for a name that no baba here has. */
export function placeOfLink(link: string, babas: readonly Pick<ApiBabaSummary, "babaId" | "studioUrl">[]): string | null {
  const [word, ...more] = (link.split("?")[0] ?? "").split("/").filter(Boolean)
  if (!word || PAGES.has(word) || more.length > 0) {
    return link
  }
  const name = decodeURIComponent(word).toLowerCase()
  const baba = babas.find((b) => decodeURIComponent(linkOf(b)) === `/${name}`) ?? babas.find((b) => b.babaId === name)

  return baba ? babaPlace(baba.babaId) : null
}

export function skillPlace(skill: string, view: "" | "/audit" | "/settings" = ""): string {
  return `/skills/${encodeURIComponent(skill)}${view}`
}

export function parseRoute(place: string): StudioRoute {
  const [section, name, view, ...more] = (place.split("?")[0] ?? "").split("/").filter(Boolean)
  if (section === "babas" && name) {
    return { kind: "baba", babaId: decodeURIComponent(name) }
  }
  if (section === "skills" && name) {
    const skill = decodeURIComponent(name)

    return { kind: view === "audit" && more.length === 0 ? "skill-audit" : "skill", skill }
  }

  if (section === "audit") {
    return { kind: !name ? "audit" : name === "voss" && !view ? "voss-audit" : "home" }
  }

  return { kind: "home" }
}

/** The page a route shows. */
export type PageScope =
  | { readonly kind: "voss"; readonly view: "audit" }
  | { readonly kind: "home"; readonly view: "audit" }
  | { readonly kind: "skill"; readonly skillSlug: string; readonly view: "promptware" | "audit" }

/** Null for a baba, and where nothing is in view. */
export function pageOf(route: StudioRoute): PageScope | null {
  switch (route.kind) {
    case "audit":
      return { kind: "home", view: "audit" }
    case "voss-audit":
      return { kind: "voss", view: "audit" }
    case "skill-audit":
      return { kind: "skill", skillSlug: route.skill, view: "audit" }
    case "skill":
      return { kind: "skill", skillSlug: route.skill, view: "promptware" }
    default:
      return null
  }
}

/** Whose settings: the voss's, the home's (`null` skill), or one skill's. */
export interface SettingsScope {
  readonly skill: string | null
  readonly voss?: true
}

/** Whose settings a place asks for, if any. */
export function settingsScopeOf(place: string): SettingsScope | null {
  const parts = (place.split("?")[0] ?? "").split("/").filter(Boolean)
  if (parts[0] === "settings" && parts.length <= 2) {
    return parts.length === 1 ? { skill: null } : parts[1] === "voss" ? { skill: null, voss: true } : null
  }

  return parts.length === 3 && parts[0] === "skills" && parts[2] === "settings" ? { skill: decodeURIComponent(parts[1]!) } : null
}
