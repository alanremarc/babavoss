// The key of the palette, wherever it is pressed: in Studio itself, or in the screen of the baba in view, which passes it on

import { useEffect, useRef } from "react"
import { isPaletteKey, paletteAskedIn } from "../core/keys.ts"

/** The message of a screen counts only from the frame in view, and from the origin that frame was given. */
function isFromScreen(ev: MessageEvent, babaId: string): boolean {
  const frame = document.querySelector<HTMLIFrameElement>(`iframe[data-baba-frame="${CSS.escape(babaId)}"]`)

  return Boolean(frame && ev.source === frame.contentWindow && ev.origin === new URL(frame.src).origin)
}

export function usePaletteKey(inViewId: string | null, onKey: () => void): void {
  const latest = useRef({ inViewId, onKey })
  latest.current = { inViewId, onKey }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isPaletteKey(e)) {
        return
      }
      e.preventDefault()
      if (!e.repeat) {
        latest.current.onKey()
      }
    }
    const onMessage = (ev: MessageEvent) => {
      const babaId = paletteAskedIn(ev.data)
      if (babaId && babaId === latest.current.inViewId && isFromScreen(ev, babaId)) {
        latest.current.onKey()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("message", onMessage)

    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("message", onMessage)
    }
  }, [])
}
