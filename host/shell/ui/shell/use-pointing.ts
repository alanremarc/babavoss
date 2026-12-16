// Shell pointing & follow-offer hook: navigates immediately when idle or shows a gentle offer while the person types or just acted.
import { useCallback, useEffect, useRef, useState } from "react"
import { arrival, placeOf, pointedSince, typingIn, type Pointed } from "./pointing.ts"

export function usePointing({
  pointed,
  go,
}: {
  pointed: Pointed | undefined
  go: (key: string, route?: string) => void
}) {
  const seenPointed = useRef(pointed?.n)
  const [offer, setOffer] = useState<string>()
  const actedAt = useRef(0)

  useEffect(() => {
    const markActed = () => {
      actedAt.current = Date.now()
    }

    window.addEventListener("pointerdown", markActed, { capture: true })
    window.addEventListener("keydown", markActed, { capture: true })

    return () => {
      window.removeEventListener("pointerdown", markActed, { capture: true })
      window.removeEventListener("keydown", markActed, { capture: true })
    }
  }, [])

  useEffect(() => {
    const { seen, fresh } = pointedSince(seenPointed.current, pointed)

    seenPointed.current = seen
    if (!fresh) return

    const place = placeOf(fresh.at)

    if (arrival({ typing: typingIn(document.activeElement), acted: actedAt.current }, Date.now()) === "go") {
      go(place.key, place.route)
    } else {
      setOffer(fresh.at)
    }
  }, [pointed, go])

  const seedPointed = useCallback((n: number | undefined) => {
    if (seenPointed.current === undefined) seenPointed.current = n ?? 0
  }, [])

  const clearOffer = useCallback(() => setOffer(undefined), [])

  return { offer, clearOffer, seedPointed }
}
