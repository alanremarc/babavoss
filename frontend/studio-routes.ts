// Pure addresses inside one home's tab: which page a place names, and whose settings are open over it

/** Every place is written without the home segment: the shell adds and removes it at the address bar. */
export type StudioRoute =
  | { readonly kind: "home" }
  | { readonly kind: "audit" }
  /** The audit of every home: the voss's own, shown from inside the home this tab hosts. */
  | { readonly kind: "voss-audit" }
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

  if (section === "audit") {
    return { kind: !name ? "audit" : name === "voss" && !view ? "voss-audit" : "home" }
  }

  return { kind: "home" }
}

/** Whose settings a place asks for: the voss's, the home's (`null` skill), one skill's, or none. */
export function settingsScopeOf(place: string): { readonly skill: string | null; readonly voss?: true } | null {
  const parts = (place.split("?")[0] ?? "").split("/").filter(Boolean)
  if (parts[0] === "settings" && parts.length <= 2) {
    return parts.length === 1 ? { skill: null } : parts[1] === "voss" ? { skill: null, voss: true } : null
  }

  return parts.length === 3 && parts[0] === "skills" && parts[2] === "settings" ? { skill: decodeURIComponent(parts[1]!) } : null
}
