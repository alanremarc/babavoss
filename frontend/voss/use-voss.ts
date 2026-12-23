// What the voss holds, for its sheet: every home, and the babas awake in each

import { useCallback, useEffect, useMemo, useState } from "react"
import type { StudioBootstrap } from "../../sdk/contracts/index.ts"
import { awakeByHome } from "../core/babas.ts"
import type { VossApi } from "./connection.ts"
import { openEvents } from "./events.ts"
import { listAwakeBabas, listHomes } from "./requests.ts"

/**
 * Reads the voss while its sheet is open. A tab inside a home hears only that home, so with `changed` null the
 * sheet listens to the whole voss itself; otherwise it reads again whenever `changed` does.
 */
export function useVoss(bootstrap: StudioBootstrap, api: VossApi, changed: number | null) {
  const [homes, setHomes] = useState(bootstrap.initial.homes)
  const [babas, setBabas] = useState(bootstrap.initial.babas)

  const refresh = useCallback(async () => {
    try {
      const [listed, awake] = await Promise.all([listHomes(api), listAwakeBabas(api)])
      if (Array.isArray(listed?.homes)) {
        setHomes(listed.homes)
      }
      if (Array.isArray(awake?.babas)) {
        setBabas(awake.babas)
      }
    } catch {
      // A lost voss is said elsewhere, and its return reads the list again.
    }
  }, [api])

  useEffect(() => {
    // A burst of reports is read once.
    const timer = setTimeout(() => void refresh(), changed ? 80 : 0)

    return () => clearTimeout(timer)
  }, [changed, refresh])

  const listens = changed === null
  useEffect(() => {
    if (!listens) {
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const stream = openEvents(bootstrap.token)
    stream.onmessage = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void refresh(), 80)
    }

    return () => {
      clearTimeout(timer)
      stream.close()
    }
  }, [bootstrap.token, listens, refresh])

  const awake = useMemo(() => awakeByHome(babas), [babas])

  return { homes, awake }
}
