// The current route as React state, kept in step with the browser's history

import { useCallback, useEffect, useState } from "react"
import { formatRoute, parseRoute } from "../core/routes.ts"
import type { HudRoute } from "../core/routes.ts"

export type Navigate = (route: HudRoute, options?: { readonly replace?: boolean }) => void

const routeOfPage = (): HudRoute => parseRoute(location.pathname + location.search)

export function useRoute(): readonly [HudRoute, Navigate] {
  const [route, setRoute] = useState(routeOfPage)

  useEffect(() => {
    const onPopState = () => setRoute(routeOfPage())
    window.addEventListener("popstate", onPopState)

    return () => window.removeEventListener("popstate", onPopState)
  }, [])

  const navigate = useCallback<Navigate>((next, { replace = false } = {}) => {
    const path = formatRoute(next)
    if (path !== location.pathname + location.search) {
      if (replace) history.replaceState(null, "", path)
      else history.pushState(null, "", path)
    }
    setRoute(next)
  }, [])

  return [route, navigate]
}
