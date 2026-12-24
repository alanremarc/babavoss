// HUD routes: parses a path into the view it names, and formats a view back into its path

export type HudRoute =
  | { readonly kind: "home" }
  | { readonly kind: "audit"; readonly sessionId?: string; readonly skill?: string }
  | { readonly kind: "settings" }
  | { readonly kind: "session"; readonly name: string }

const HOME: HudRoute = { kind: "home" }

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

/** Parses a path with its query, such as `/-/audit?skill=canvas`. An unknown path is home. */
export function parseRoute(path: string): HudRoute {
  const [beforeHash = ""] = path.split("#", 1)
  const queryAt = beforeHash.indexOf("?")
  const pathname = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt)
  const segments = pathname.split("/").filter(Boolean)

  if (segments[0] === "-") {
    if (segments.length !== 2) return HOME
    if (segments[1] === "settings") return { kind: "settings" }
    if (segments[1] !== "audit") return HOME
    const query = new URLSearchParams(queryAt === -1 ? "" : beforeHash.slice(queryAt))
    const sessionId = query.get("sessionId")
    const skill = query.get("skill")

    return { kind: "audit", ...(sessionId ? { sessionId } : {}), ...(skill ? { skill } : {}) }
  }

  const name = segments.length === 1 ? decodeSegment(segments[0] ?? "") : null

  return name ? { kind: "session", name } : HOME
}

export function formatRoute(route: HudRoute): string {
  switch (route.kind) {
    case "home":
      return "/"
    case "settings":
      return "/-/settings"
    case "session":
      return `/${encodeURIComponent(route.name)}`
    case "audit": {
      const query = new URLSearchParams()
      if (route.sessionId) query.set("sessionId", route.sessionId)
      if (route.skill) query.set("skill", route.skill)
      const search = query.toString()

      return search ? `/-/audit?${search}` : "/-/audit"
    }
  }
}
