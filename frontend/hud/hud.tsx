// The HUD of one browser tab: the bar at rest, the palette over the baba in view or alone, and the calls that wait

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { isPaletteCovered } from "../parts/dom.ts"
import { useStudio } from "../tab/context.ts"
import { usePaletteKey } from "../tab/use-palette-key.ts"
import { BabaMenu } from "./baba-menu.tsx"
import { Bar } from "./bar.tsx"
import { HeldCalls } from "./held-calls.tsx"
import type { MenuOf } from "./menu.tsx"
import { Palette } from "./palette.tsx"

/** Where the palette stands: in the centre at its full height. A shorter one keeps its field in the same place. */
function PaletteStage({ children }: { readonly children: ReactNode }) {
  return (
    <div data-slot="palette-stage" className="pointer-events-none absolute inset-0 z-40 flex justify-center px-3">
      <div className="absolute top-[max(0.75rem,calc(50%-15rem))] flex max-h-[min(30rem,calc(100%-1.5rem))] w-[36rem] max-w-[calc(100%-1.5rem)] flex-col">{children}</div>
    </div>
  )
}

/** The bottom left corner: the calls that wait, over the bar. */
function Corner({ children }: { readonly children: ReactNode }) {
  return (
    <div
      data-slot="hud"
      className="pointer-events-none absolute bottom-3 left-3 z-40 flex max-h-[calc(100%-1.5rem)] w-[27rem] max-w-[calc(100%-1.5rem)] flex-col justify-end gap-2 *:pointer-events-auto"
    >
      {children}
    </div>
  )
}

function focusScreen(babaId: string | null): void {
  if (babaId) {
    document.querySelector<HTMLElement>(`[data-baba-frame="${CSS.escape(babaId)}"]`)?.focus()
  }
}

export function Hud({
  activeBabaId,
  alone,
  previousBabaId,
}: {
  /** The baba in view. */
  readonly activeBabaId: string | null
  /** Neither a baba nor a page is in view, so the palette is the page. */
  readonly alone: boolean
  /** The baba that was in view before that one, or last when none is. */
  readonly previousBabaId: string | null
}) {
  const { babas, heldCalls, here, lookEverywhere, openBaba, route, settings, unreadIds } = useStudio()
  const [asked, setAsked] = useState(false)
  const open = asked || alone

  // Whatever the person chose is in view now, and the palette has done its work.
  const [seenRoute, setSeenRoute] = useState(route)
  if (seenRoute !== route) {
    setSeenRoute(route)
    setAsked(false)
  }

  const close = useCallback(() => {
    setAsked(false)
    focusScreen(activeBabaId)
  }, [activeBabaId])

  // A baba that was picked gets the keys, so that the next Ctrl K comes from its screen.
  const wasOpen = useRef(open)
  useEffect(() => {
    if (wasOpen.current && !open) {
      focusScreen(activeBabaId)
    }
    wasOpen.current = open
  }, [activeBabaId, open])

  const pick = useCallback(
    (baba: ApiBabaSummary) => {
      if (baba.babaId === activeBabaId) {
        close()
      } else {
        void openBaba(baba)
      }
    },
    [activeBabaId, close, openBaba],
  )

  usePaletteKey(activeBabaId, () => {
    if (isPaletteCovered()) {
      return
    }
    if (alone) {
      document.querySelector<HTMLInputElement>('[data-slot="palette-field"]')?.focus()
    } else if (asked) {
      close()
    } else {
      setAsked(true)
    }
  })

  // The field hears Escape itself. This is for a palette whose field lost the focus.
  useEffect(() => {
    if (!asked) {
      return
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !isPaletteCovered()) {
        e.preventDefault()
        close()
      }
    }
    window.addEventListener("keydown", onKeyDown)

    return () => window.removeEventListener("keydown", onKeyDown)
  }, [asked, close])

  // The palette finds the firmware of every folder.
  useEffect(() => lookEverywhere(open), [lookEverywhere, open])

  const babaMenu = useCallback(
    (baba: ApiBabaSummary): MenuOf =>
      (shut) => <BabaMenu baba={baba} inView={baba.babaId === activeBabaId} onPick={pick} close={shut} />,
    [activeBabaId, pick],
  )
  const activeBaba = babas.find((baba) => baba.babaId === activeBabaId)

  return (
    <>
      {asked && !alone && (
        <div
          data-slot="palette-scrim"
          onPointerDown={(e) => {
            // The click would take the focus that goes back to the baba.
            e.preventDefault()
            // A click that only shuts a menu leaves the palette open.
            if (!isPaletteCovered()) {
              close()
            }
          }}
          className="absolute inset-0 z-30 bg-background/60"
        />
      )}

      <Corner>
        <HeldCalls onPick={pick} />
        {!open && settings.bar && (
          <Bar
            baba={activeBaba}
            signals={{
              waiting: heldCalls.length > 0,
              updateFailed: Boolean(activeBaba?.updateFailed),
              unread: babas.some((baba) => baba.homeDir === here && baba.babaId !== activeBabaId && unreadIds.has(baba.babaId)),
            }}
            menu={activeBaba ? babaMenu(activeBaba) : null}
            onOpen={() => setAsked(true)}
          />
        )}
      </Corner>

      {open && (
        <PaletteStage>
          <Palette
            key={alone ? "page" : "over"}
            alone={alone}
            inViewId={activeBabaId}
            previousId={previousBabaId}
            babaMenu={babaMenu}
            onPick={pick}
            onClose={close}
          />
        </PaletteStage>
      )}
    </>
  )
}
