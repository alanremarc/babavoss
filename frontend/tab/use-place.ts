// Where one tab is inside its home: the place in view, the link the browser shows for it, and the settings open over it

import { useCallback, useEffect, useRef, useState } from "react"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { homePath, placeOf } from "../core/homes.ts"
import { linkOf, parseRoute, placeOfLink, settingsScopeOf } from "../core/studio-routes.ts"

/** The address of a place as the browser shows it. A baba shows by its name. */
function urlOf(slug: string, place: string, babas: readonly ApiBabaSummary[]): string {
  const route = parseRoute(place)
  const baba = route.kind === "baba" ? babas.find((b) => b.babaId === route.babaId) : undefined

  return homePath(slug, baba ? linkOf(baba) : place)
}

/** A place names a baba by its id, whatever the link says. `initialBabas` are those the page came with. */
export function usePlace(slug: string, initialBabas: readonly ApiBabaSummary[]) {
  const babasRef = useRef(initialBabas)
  /** The place a link leads to. A name that no baba has leads home. */
  const read = useCallback((): string => placeOfLink(placeOf(slug, location.pathname), babasRef.current) ?? "/", [slug])

  const [address, setAddress] = useState(read)
  const addressRef = useRef(address)
  addressRef.current = address
  /** The link the page was opened with named a baba this home does not have. */
  const [lostLink] = useState(() => {
    const link = placeOf(slug, location.pathname)

    return placeOfLink(link, initialBabas) === null ? decodeURIComponent(link.slice(1)) : null
  })
  const settingsScope = settingsScopeOf(address)
  // Settings open over the page they were asked from, which stays as it was. On a fresh load that page is home.
  const [route, setRoute] = useState<string>(() => (settingsScope ? "/" : address))
  if (!settingsScope && route !== address) {
    setRoute(address)
  }

  /** `rawTo` is a place inside this home, such as "/skills/review". */
  const navigate = useCallback((rawTo: string, { replace = false }: { readonly replace?: boolean } = {}) => {
    const to = rawTo || "/"

    if (addressRef.current !== to) {
      // The entry keeps the place itself, since a name can change after it.
      history[replace ? "replaceState" : "pushState"]({ place: to }, "", urlOf(slug, to, babasRef.current))
    }
    setAddress(to)
  }, [slug])

  /** Brings the link up to date with the babas as they are now called. */
  const relink = useCallback((babas: readonly ApiBabaSummary[]) => {
    babasRef.current = babas
    const url = urlOf(slug, addressRef.current, babas)
    if (location.pathname !== url) {
      history.replaceState({ place: addressRef.current }, "", url)
    }
  }, [slug])

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const kept = (e.state as { readonly place?: unknown } | null)?.place
      setAddress(typeof kept === "string" ? kept : read())
    }
    window.addEventListener("popstate", onPop)

    return () => window.removeEventListener("popstate", onPop)
  }, [read])

  return { route, settingsScope, lostLink, navigate, relink }
}
