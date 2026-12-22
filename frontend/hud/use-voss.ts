// What the voss holds, for its sheet: every home, and the babas awake in each

import { useCallback, useEffect, useMemo, useState } from "react"
import type { ApiBabasResponse, ApiBabaSummary, ApiHomesResponse, ApiHomeSummary } from "../../sdk/contracts/index.ts"
import { changedAt, isAwake } from "../babas.ts"
import type { StudioBootstrap } from "../context.tsx"
import { homeOfUrl } from "../homes.ts"
import type { HostApi } from "../host-connection.ts"

/** The awake babas of every home by the home's slug, newest change first. */
export function awakeByHome(babas: readonly ApiBabaSummary[]): ReadonlyMap<string, readonly ApiBabaSummary[]> {
  const byHome = new Map<string, ApiBabaSummary[]>()
  const newestFirst = [...babas]
    .filter(isAwake)
    .sort((a, b) => Date.parse(changedAt(b)) - Date.parse(changedAt(a)) || a.babaId.localeCompare(b.babaId))
  for (const baba of newestFirst) {
    const slug = homeOfUrl(baba.studioUrl)
    if (slug) {
      byHome.set(slug, [...(byHome.get(slug) ?? []), baba])
    }
  }

  return byHome
}

/**
 * Reads the voss while its sheet is open. A tab inside a home hears only that home, so with `changed` null the
 * sheet listens to the whole voss itself; otherwise it reads again whenever `changed` does.
 */
export function useVoss(bootstrap: StudioBootstrap, api: HostApi, changed: number | null) {
  const [homes, setHomes] = useState<readonly ApiHomeSummary[]>(() => bootstrap.initial?.homes ?? [])
  const [babas, setBabas] = useState<readonly ApiBabaSummary[]>(() => bootstrap.initial?.babas ?? [])

  const refresh = useCallback(async () => {
    try {
      const [listed, awake] = await Promise.all([
        api<ApiHomesResponse>("/__api/homes"),
        api<ApiBabasResponse>("/__api/babas?peek=1"),
      ])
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
    const stream = new EventSource(`/__api/events?token=${encodeURIComponent(bootstrap.token)}`)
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

  return { homes, awake, refresh }
}
