// Where one tab is inside its home: the place in the browser's address, and the settings open over it

import { useCallback, useEffect, useState } from "react"
import { homePath, placeOf } from "../core/homes.ts"
import { settingsScopeOf } from "../core/studio-routes.ts"

export function usePlace(slug: string) {
  const [address, setAddress] = useState<string>(() => placeOf(slug, location.pathname))
  const settingsScope = settingsScopeOf(address)
  // Settings open over the page they were asked from, which stays as it was. On a fresh load that page is home.
  const [route, setRoute] = useState<string>(() => (settingsScope ? "/" : address))
  if (!settingsScope && route !== address) {
    setRoute(address)
  }

  /** `rawTo` is a place inside this home, such as "/skills/review". */
  const navigate = useCallback((rawTo: string, { replace = false }: { readonly replace?: boolean } = {}) => {
    const to = rawTo || "/"
    const url = homePath(slug, to)

    if (location.pathname !== url) {
      history[replace ? "replaceState" : "pushState"](null, "", url)
    }
    setAddress(to)
  }, [slug])

  useEffect(() => {
    const onPop = () => setAddress(placeOf(slug, location.pathname))
    window.addEventListener("popstate", onPop)

    return () => window.removeEventListener("popstate", onPop)
  }, [slug])

  return { route, settingsScope, navigate }
}
