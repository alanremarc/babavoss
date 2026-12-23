// The title of a browser tab: what is in view, then the home

import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { babaName } from "./babas.ts"
import { type Place, placeLabel } from "./homes.ts"
import type { StudioRoute } from "./studio-routes.ts"

export function tabTitle(route: StudioRoute, home: Place, vossName: string, babas: readonly ApiBabaSummary[]): string {
  const homeName = placeLabel(home)
  switch (route.kind) {
    case "baba": {
      const baba = babas.find((b) => b.babaId === route.babaId)

      return `${baba ? babaName(baba) : route.babaId} · ${homeName}`
    }
    case "skill-audit":
      return `${route.skill} audit · ${homeName}`
    case "skill":
      return `${route.skill} · ${homeName}`
    case "audit":
      return `Audit · ${homeName}`
    case "voss-audit":
      return `Audit · ${vossName}`
    default:
      return homeName
  }
}
