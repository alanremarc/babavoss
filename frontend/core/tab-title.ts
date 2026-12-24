// The title of a browser tab: what is in view, then the folder it is about, or the voss

import type { ApiBabaSummary, ApiFolder } from "../../sdk/contracts/index.ts"
import { babaName } from "./babas.ts"
import { folderLabel } from "./folders.ts"
import type { StudioRoute } from "./studio-routes.ts"

export function tabTitle(route: StudioRoute, folder: ApiFolder | null, vossName: string, babas: readonly ApiBabaSummary[]): string {
  const where = folder ? folderLabel(folder) : vossName
  switch (route.kind) {
    case "baba": {
      const baba = babas.find((b) => b.babaId === route.babaId)

      return `${baba ? babaName(baba) : route.babaId} · ${where}`
    }
    case "skill-audit":
      return `${route.skill} audit · ${where}`
    case "skill":
      return `${route.skill} · ${where}`
    case "audit":
      return `Audit · ${where}`
    default:
      return where
  }
}
