// The HUD of one browser tab: at rest the faces of the voss, the home and the baba in view, and opened the sheet of the voss or of the home

import { Fragment, type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { BabaAvatar } from "../baba-avatar.tsx"
import { babaAbout, isAwake, listBabas } from "../babas.ts"
import { useStudio } from "../context.tsx"
import { placeLabel } from "../homes.ts"
import { RING } from "../skills/parts.tsx"
import { BabaMenu } from "./baba-menu.tsx"
import { babaHint } from "./baba-row.tsx"
import { HeldCalls } from "./held-calls.tsx"
import { HomeSheet } from "./home-sheet.tsx"
import { Menu, type MenuOf } from "./menu.tsx"
import { HomeMenu, vossFacts, VossMenu } from "./menus.tsx"
import { Edge, HomeMark, HUD_ALONE, HUD_OVER, Inner, Sheet, VossMark } from "./parts.tsx"
import { VossSheet } from "./voss-sheet.tsx"

/** What holds babas, and so has a sheet that lists what is inside. */
type Level = "voss" | "home"

/** What one face of the HUD at rest stands for. */
interface RestStep {
  readonly key: "voss" | "home" | "baba"
  readonly label: string
  readonly hint?: string
  readonly mark: ReactNode
  readonly menu: MenuOf
  /** Goes to what the face stands for. Absent for what is in view already: a click opens its menu instead. */
  readonly onOpen?: () => void
  /** Something inside changed out of view. */
  readonly dot?: boolean
}

/**
 * The HUD at rest: the faces of the voss, the home, and the baba in view. Their words unfold beside the marks, never
 * between them, so a mark stays under the pointer that came for it. A right click on any opens its menu.
 */
function Rest({ steps }: { readonly steps: readonly RestStep[] }) {
  const [pointed, setPointed] = useState<RestStep["key"] | null>(null)
  const [menuOf, setMenuOf] = useState<RestStep["key"] | null>(null)
  const run = (step: RestStep) => (step.onOpen ? step.onOpen() : setMenuOf(step.key))

  return (
    <div
      data-slot="hud-rest"
      role="toolbar"
      aria-label="Where you are"
      onPointerLeave={() => setPointed(null)}
      className="group/rest flex h-[34px] max-w-full items-center self-start rounded-full border border-border bg-popover px-[7px] shadow-popover"
    >
      <span className="flex shrink-0 items-center gap-1.5">
        {steps.map((step) => (
          <Menu
            key={step.key}
            side="top"
            menu={step.menu}
            open={menuOf === step.key}
            onOpenChange={(open) => setMenuOf(open ? step.key : null)}
            className="flex"
          >
            <button
              type="button"
              data-level={step.key}
              aria-label={step.hint ?? step.label}
              title={step.hint}
              aria-haspopup="dialog"
              onClick={() => run(step)}
              onPointerEnter={() => setPointed(step.key)}
              className={cn("relative flex h-6 shrink-0 cursor-pointer items-center rounded-full text-foreground/80 transition-colors hover:text-foreground", RING)}
            >
              {step.mark}
              {step.dot && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-primary ring-2 ring-popover" />}
            </button>
          </Menu>
        ))}
      </span>
      <span
        className={cn(
          "grid min-w-0 grid-cols-[0fr] opacity-0 transition-[grid-template-columns,opacity] duration-200 ease-out group-hover/rest:grid-cols-[1fr] group-hover/rest:opacity-100 group-has-[:focus-visible]/rest:grid-cols-[1fr] group-has-[:focus-visible]/rest:opacity-100 motion-reduce:transition-none",
          menuOf && "grid-cols-[1fr] opacity-100",
        )}
      >
        <span className="min-w-0 overflow-hidden">
          <span aria-hidden className="flex min-w-0 items-center gap-1.5 pr-1.5 pl-2.5 text-meta whitespace-nowrap">
            {steps.map((step, i) => (
              <Fragment key={step.key}>
                {i > 0 && <span className="text-subtle-foreground/60 select-none">/</span>}
                <button
                  type="button"
                  tabIndex={-1}
                  data-name={step.key}
                  onClick={() => run(step)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setMenuOf(step.key)
                  }}
                  onPointerEnter={() => setPointed(step.key)}
                  className={cn(
                    "max-w-44 cursor-pointer truncate outline-none transition-colors",
                    pointed === step.key || menuOf === step.key ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {step.label}
                </button>
              </Fragment>
            ))}
          </span>
        </span>
      </span>
    </div>
  )
}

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
    if (e.defaultPrevented || document.querySelector('[role="menu"], [role="dialog"]')) {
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
