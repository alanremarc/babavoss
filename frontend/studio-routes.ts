// Pure addresses of one home's shell: which page a place names, and whose settings are open over it

/** Every place is written without the home segment: the shell adds and removes it at the address bar. */
export type StudioRoute =
  | { readonly kind: "home" }
  | { readonly kind: "audit" }
  | { readonly kind: "skill"; readonly skill: string }
  | { readonly kind: "skill-audit"; readonly skill: string }
  | { readonly kind: "baba"; readonly babaId: string }

export function babaPlace(babaId: string): string {
  return `/babas/${encodeURIComponent(babaId)}`
}

export function skillPlace(skill: string, view: "" | "/audit" | "/settings" = ""): string {
  return `/skills/${encodeURIComponent(skill)}${view}`
}

export function parseRoute(place: string): StudioRoute {
  const [section, name, view, ...more] = (place.split("?")[0] ?? "").split("/").filter(Boolean)
  // Links from before 0.94.0 say tasks, and tabs left open still hold them.
  if ((section === "babas" || section === "tasks") && name) {
    return { kind: "baba", babaId: decodeURIComponent(name) }
  }
  if (section === "skills" && name) {
    const skill = decodeURIComponent(name)

    return { kind: view === "audit" && more.length === 0 ? "skill-audit" : "skill", skill }
  }

  return { kind: section === "audit" && !name ? "audit" : "home" }
}

/** Whose settings a place asks for: the home's (`null` skill), one skill's, or none. */
export function settingsScopeOf(place: string): { readonly skill: string | null } | null {
  const parts = (place.split("?")[0] ?? "").split("/").filter(Boolean)
  if (parts.length === 1 && parts[0] === "settings") {
    return { skill: null }
  }

  return parts.length === 3 && parts[0] === "skills" && parts[2] === "settings" ? { skill: decodeURIComponent(parts[1]!) } : null
}
