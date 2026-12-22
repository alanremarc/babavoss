// Names `babavoss/ui` had before babas: tasks were `surfaces`, and actions were `handles`

import { withHandles } from "../client/index.ts"
import type { ShownView } from "../contracts/index.ts"
import { useBaba, type UseBabaState } from "./baba.tsx"

/** @deprecated Use `UseBabaState`. */
export interface UseSurfaceState extends Omit<UseBabaState, "view"> {
  readonly view: ShownView | null
  readonly taskId: string | undefined
}

/** @deprecated Use `useBaba`. */
export function useSurface(route = "/"): UseSurfaceState {
  const state = useBaba(route)

  return { ...state, view: state.view ? withHandles(state.view) : null, taskId: state.babaId }
}
