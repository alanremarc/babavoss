// Where one tab is: the place in view, the link the browser shows for it, and the settings open over it

import { useCallback, useEffect, useRef, useState } from "react"
import type { ApiBabaSummary, StudioInitialState } from "../../sdk/contracts/index.ts"
import { folderOf, linkOf, parseRoute, placeFrom, placeIn, placeOfLink, settingsScopeOf } from "../core/studio-routes.ts"

const linkNow = (): string => location.pathname + location.search

/** The link of a place as the browser shows it. A baba shows by its name. */
function urlOf(place: string, babas: readonly ApiBabaSummary[]): string {
  const route = parseRoute(place)
  const baba = route.kind === "baba" ? babas.find((b) => b.babaId === route.babaId) : undefined

  return baba ? linkOf(baba) : place
}

/** A place names a baba by its id, whatever the link says. `initial` is what the page came with. */
export function usePlace(initial: Pick<StudioInitialState, "babas" | "homeDir">) {
  const babasRef = useRef(initial.babas)
  /** The place a link leads to. A name that no baba has leads to the palette. */
  const read = useCallback((): string => placeOfLink(linkNow(), babasRef.current) ?? "/", [])

  const [address, setAddress] = useState(() => {
    const place = read()

    // The voss answers with the whole path of the folder, however the link writes it.
    return folderOf(place) ? placeIn(place, initial.homeDir ?? null) : place
  })
  const addressRef = useRef(address)
  addressRef.current = address
  /** The link the page was opened with named a baba this voss does not have. */
  const [lostLink] = useState(() => (placeOfLink(linkNow(), initial.babas) === null ? decodeURIComponent(location.pathname.slice(1)) : null))
  const settingsScope = settingsScopeOf(address)
  // Settings open over the page they were asked from, which stays as it was. On a fresh load that page is the palette.
  const [route, setRoute] = useState<string>(() => (settingsScope ? placeIn("/", folderOf(address)) : address))
  if (!settingsScope && route !== address) {
    setRoute(address)
  }

  /** `to` is a place, such as "/-/skills/review". With `replace` it is a place the tab was at, and is taken as it is. */
  const navigate = useCallback((to: string, { replace = false }: { readonly replace?: boolean } = {}) => {
    const place = replace ? to : placeFrom(addressRef.current, to)

    if (addressRef.current !== place) {
      // The entry keeps the place itself, since a name can change after it.
      history[replace ? "replaceState" : "pushState"]({ place }, "", urlOf(place, babasRef.current))
    }
    setAddress(place)
  }, [])

  /** Brings the link up to date with the babas as they are now called. */
  const relink = useCallback((babas: readonly ApiBabaSummary[]) => {
    babasRef.current = babas
    const url = urlOf(addressRef.current, babas)
    if (linkNow() !== url) {
      history.replaceState({ place: addressRef.current }, "", url)
    }
  }, [])

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const kept = (e.state as { readonly place?: unknown } | null)?.place
      setAddress(typeof kept === "string" ? kept : read())
    }
    window.addEventListener("popstate", onPop)

    return () => window.removeEventListener("popstate", onPop)
  }, [read])

  return { address, route, settingsScope, lostLink, navigate, relink }
}
