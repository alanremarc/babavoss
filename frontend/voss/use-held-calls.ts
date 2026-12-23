// The host calls that wait for the person, in every home, as the voss last reported them

import { useCallback, useState } from "react"
import type { ApiHeldCallsResponse, HeldCall, StudioEvent } from "../../sdk/contracts/index.ts"
import type { VossApi } from "./connection.ts"
import { listHeldCalls } from "./requests.ts"

export function useHeldCalls(initial: readonly HeldCall[]) {
  const [calls, setCalls] = useState(initial)

  /** Reads the list again, for whatever changed while the stream was down. */
  const read = useCallback((api: VossApi) => {
    void listHeldCalls(api).then(
      (res) => res.calls && setCalls(res.calls),
      () => {},
    )
  }, [])

  /** Takes the list from an event. False for an event that is about something else. */
  const hear = useCallback((event: StudioEvent): boolean => {
    if (event.type !== "calls_changed" || !event.payload) {
      return false
    }
    setCalls((event.payload as ApiHeldCallsResponse).calls ?? [])

    return true
  }, [])

  return { calls, read, hear }
}
