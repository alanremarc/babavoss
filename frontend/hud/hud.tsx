// The HUD of one browser tab: at rest the faces of the voss, the home and the baba in view, and opened the sheet of the voss or of the home

import { useCallback, useEffect, useRef, useState } from "react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { babaAbout, babaHint, isAwake, listBabas } from "../core/babas.ts"
import { placeLabel } from "../core/homes.ts"
import { vossFacts } from "../core/voss-facts.ts"
import { BabaAvatar } from "../parts/baba-face.tsx"
import { isOverlayOpen } from "../parts/dom.ts"
import { HomeMark } from "../parts/home-face.tsx"
import { VossMark } from "../parts/voss-face.tsx"
import { useStudio } from "../tab/context.ts"
import { BabaMenu } from "./baba-menu.tsx"
import { HeldCalls } from "./held-calls.tsx"
import { HomeMenu } from "./home-menu.tsx"
import { HomeSheet } from "./home-sheet.tsx"
import { Menu, type MenuOf } from "./menu.tsx"
import { Rest } from "./rest.tsx"
import { Edge, HUD_ALONE, HUD_OVER, Inner, Sheet } from "./sheet.tsx"
import { VossMenu } from "./voss-menu.tsx"
import { VossSheet } from "./voss-sheet.tsx"

/** What holds babas, and so has a sheet that lists what is inside. */
type Level = "voss" | "home"

export function Hud({
  activeBabaId,
  alone,
  lastBabaId,
}: {
  /** The baba in view. */
  readonly activeBabaId: string | null
  /** Nothing lies under the HUD, so the sheet of the home is the page. */
  readonly alone: boolean
  /** The baba last in view in this tab, to go back to. */
  readonly lastBabaId: () => string | null
}) {
  const { api, babas, bootstrap, heldCalls, home, navigate, notify, openBaba, openingIds, route, show, unreadIds } = useStudio()
  const [asked, setAsked] = useState<Level | null>(null)

  // Whatever the person chose is in view now, and the sheet has done its work.
  const [seenRoute, setSeenRoute] = useState(route)
  if (seenRoute !== route) {
    setSeenRoute(route)
    setAsked(null)
  }

  const activeBaba = babas.find((baba) => baba.babaId === activeBabaId)
  const level: Level | null = asked ?? (alone ? "home" : null)
  const over = level !== null && !alone

  const close = useCallback(() => {
    setAsked(null)
    if (activeBabaId) {
      document.querySelector<HTMLElement>(`[data-baba-frame="${CSS.escape(activeBabaId)}"]`)?.focus()
    }
  }, [activeBabaId])

  const pick = (baba: ApiBabaSummary) => {
    if (baba.babaId === activeBabaId) {
      close()
    } else {
      void openBaba(baba.skill, baba.babaId)
    }
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || isOverlayOpen()) {
      return
    }
    if (e.key === "Escape" && asked) {
      e.preventDefault()
      close()
    } else if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault()
      if (asked) {
        close()
      } else if (!alone) {
        setAsked("home")
      } else {
        // The home is all this tab shows, so the key leads back to the baba it showed last.
        const last = babas.find((baba) => baba.babaId === lastBabaId() && isAwake(baba))
        if (last) {
          void show(last.babaId)
        }
      }
    }
  }
  const onKeyRef = useRef(onKey)
  onKeyRef.current = onKey
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyRef.current(e)
    window.addEventListener("keydown", listener)

    return () => window.removeEventListener("keydown", listener)
  }, [])

  const voss = vossFacts(bootstrap)
  const awakeHere = listBabas(babas, openingIds).filter((baba) => isAwake(baba) || openingIds.has(baba.babaId))
  const unreadElsewhere = babas.some((baba) => baba.babaId !== activeBabaId && unreadIds.has(baba.babaId))
  const openHome = () => setAsked(alone ? null : "home")

  const vossMenu: MenuOf = (shut) => <VossMenu voss={voss} go={navigate} close={shut} />
  const homeMenu: MenuOf = (shut) => (
    <HomeMenu
      home={home}
      voss={voss}
      api={api}
      go={(place) => (place === "/" ? openHome() : navigate(place))}
      inView={level === "home"}
      onProblem={notify}
      close={shut}
    />
  )
  const babaMenu =
    (baba: ApiBabaSummary): MenuOf =>
    (shut) => <BabaMenu baba={baba} inView={baba.babaId === activeBabaId} onPick={pick} close={shut} />

  return (
    <>
      {over && (
        <div
          data-slot="hud-scrim"
          onPointerDown={() => {
            // A click that only shuts a menu leaves the sheet as it is.
            if (!document.querySelector('[data-slot="object-menu"]')) {
              close()
            }
          }}
          className="absolute inset-0 z-30 bg-background/60"
        />
      )}

      <div data-slot="hud" data-level={level ?? "rest"} className={cn("z-40", alone ? HUD_ALONE : HUD_OVER)}>
        <HeldCalls calls={heldCalls} api={api} notify={notify} babas={babas} ownHome={home.slug} onPick={pick} />

        {level === null ? (
          <Rest
            steps={[
              { key: "voss", label: voss.name, mark: <VossMark />, menu: vossMenu, onOpen: () => setAsked("voss") },
              {
                key: "home",
                label: placeLabel(home),
                mark: <HomeMark place={home} round />,
                menu: homeMenu,
                onOpen: () => setAsked("home"),
                dot: unreadElsewhere,
              },
              ...(activeBaba
                ? [
                    {
                      key: "baba" as const,
                      label: babaAbout(activeBaba),
                      hint: babaHint(activeBaba),
                      mark: <BabaAvatar baba={activeBaba} className="h-5" />,
                      menu: babaMenu(activeBaba),
                    },
                  ]
                : []),
            ]}
          />
        ) : (
          <Sheet data-slot="hud-sheet" data-level={level}>
            {level === "voss" ? (
              <VossSheet
                bootstrap={bootstrap}
                api={api}
                changed={null}
                own={{
                  home,
                  babas: awakeHere,
                  onOpen: openHome,
                  onOpenBaba: (babaId) => {
                    const baba = babas.find((b) => b.babaId === babaId)
                    if (baba) {
                      pick(baba)
                    }
                  },
                  onGo: navigate,
                  babaMenu,
                }}
              />
            ) : (
              <>
                <Menu menu={vossMenu} data-slot="voss-edge" className="shrink-0">
                  <Edge level="voss" mark={<VossMark />} onOpen={() => setAsked("voss")}>
                    {voss.name}
                  </Edge>
                </Menu>
                <Inner>
                  <HomeSheet inViewId={activeBabaId} onPick={pick} menu={homeMenu} />
                </Inner>
              </>
            )}
          </Sheet>
        )}
      </div>
    </>
  )
}
