// The HUD of one browser tab: at rest three marks over the baba in view, and opened the sheet of the voss, the home, or a baba

import { Fragment, type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { BabaAvatar } from "../baba-avatar.tsx"
import { babaLabel, isAwake, listBabas } from "../babas.ts"
import { useStudio } from "../context.tsx"
import { placeLabel } from "../homes.ts"
import { RING } from "../skills/parts.tsx"
import { BabaSheet } from "./baba-sheet.tsx"
import { HeldCalls } from "./held-calls.tsx"
import { HomeSheet } from "./home-sheet.tsx"
import { Edge, HomeMark, HomeName, HUD_ALONE, HUD_OVER, Inner, Sheet, Tool, VossMark } from "./parts.tsx"
import { VossSheet } from "./voss-sheet.tsx"

type Level = "voss" | "home" | "baba"

/** The sheet the person asked for. `babaId` names a baba other than the one in view. */
interface Asked {
  readonly level: Level
  readonly babaId?: string
}

/** What one mark of the HUD at rest stands for. */
interface RestStep {
  readonly level: Level
  readonly label: string
  readonly mark: ReactNode
  /** Something inside changed out of view. */
  readonly dot?: boolean
}

/**
 * The HUD at rest: one mark for the voss, the home, and the baba in view. Their names unfold beside the marks, never
 * between them, so a mark stays under the pointer that came for it.
 */
function Rest({ steps, onOpen }: { readonly steps: readonly RestStep[]; readonly onOpen: (level: Level) => void }) {
  const [pointed, setPointed] = useState<Level | null>(null)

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
          <button
            key={step.level}
            type="button"
            data-level={step.level}
            aria-label={step.label}
            aria-haspopup="dialog"
            onClick={() => onOpen(step.level)}
            onPointerEnter={() => setPointed(step.level)}
            className={cn("relative flex h-6 shrink-0 cursor-pointer items-center rounded-full text-foreground/80 transition-colors hover:text-foreground", RING)}
          >
            {step.mark}
            {step.dot && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-primary ring-2 ring-popover" />}
          </button>
        ))}
      </span>
      <span className="grid min-w-0 grid-cols-[0fr] opacity-0 transition-[grid-template-columns,opacity] duration-200 ease-out group-hover/rest:grid-cols-[1fr] group-hover/rest:opacity-100 group-has-[:focus-visible]/rest:grid-cols-[1fr] group-has-[:focus-visible]/rest:opacity-100 motion-reduce:transition-none">
        <span className="min-w-0 overflow-hidden">
          <span aria-hidden className="flex min-w-0 items-center gap-1.5 pr-1.5 pl-2.5 text-meta whitespace-nowrap">
            {steps.map((step, i) => (
              <Fragment key={step.level}>
                {i > 0 && <span className="text-subtle-foreground/60 select-none">/</span>}
                <button
                  type="button"
                  tabIndex={-1}
                  data-name={step.level}
                  onClick={() => onOpen(step.level)}
                  onPointerEnter={() => setPointed(step.level)}
                  className={cn(
                    "max-w-44 cursor-pointer truncate outline-none transition-colors",
                    pointed === step.level ? "text-foreground" : "text-muted-foreground",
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
  const [asked, setAsked] = useState<Asked | null>(null)

  // Whatever the person chose is in view now, and the sheet has done its work.
  const [seenRoute, setSeenRoute] = useState(route)
  if (seenRoute !== route) {
    setSeenRoute(route)
    setAsked(null)
  }

  const activeBaba = babas.find((baba) => baba.babaId === activeBabaId)
  const sheetBaba = asked?.babaId ? babas.find((baba) => baba.babaId === asked.babaId) : activeBaba
  const wanted = asked?.level ?? (alone ? "home" : null)
  const level: Level | null = wanted === "baba" && !sheetBaba ? "home" : wanted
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
        setAsked({ level: "home" })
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

  const vossName = bootstrap.vossName || "This computer"
  const awakeHere = listBabas(babas, openingIds).filter((baba) => isAwake(baba) || openingIds.has(baba.babaId))
  const unreadElsewhere = babas.some((baba) => baba.babaId !== activeBabaId && unreadIds.has(baba.babaId))

  return (
    <>
      {over && <div data-slot="hud-scrim" onPointerDown={close} className="absolute inset-0 z-30 bg-background/60" />}

      <div data-slot="hud" data-level={level ?? "rest"} className={cn("z-40", alone ? HUD_ALONE : HUD_OVER)}>
        <HeldCalls calls={heldCalls} api={api} notify={notify} babas={babas} ownHome={home.slug} />

        {level === null ? (
          <Rest
            steps={[
              { level: "voss", label: vossName, mark: <VossMark /> },
              { level: "home", label: placeLabel(home), mark: <HomeMark place={home} round />, dot: unreadElsewhere },
              ...(activeBaba ? [{ level: "baba" as const, label: babaLabel(activeBaba), mark: <BabaAvatar baba={activeBaba} className="h-5" /> }] : []),
            ]}
            onOpen={(to) => setAsked({ level: to })}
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
                  onOpen: () => setAsked(alone ? null : { level: "home" }),
                  onOpenBaba: (babaId) => {
                    const baba = babas.find((b) => b.babaId === babaId)
                    if (baba) {
                      pick(baba)
                    }
                  },
                }}
                tools={
                  <>
                    <Tool action="voss-audit" onClick={() => navigate("/audit/voss")}>
                      Audit
                    </Tool>
                    <Tool action="voss-settings" onClick={() => navigate("/settings/voss")}>
                      Settings
                    </Tool>
                  </>
                }
              />
            ) : (
              <>
                <Edge level="voss" mark={<VossMark />} onOpen={() => setAsked({ level: "voss" })}>
                  {vossName}
                </Edge>
                <Inner>
                  {level === "home" || !sheetBaba ? (
                    <HomeSheet inViewId={activeBabaId} onPick={pick} onActions={(babaId) => setAsked({ level: "baba", babaId })} />
                  ) : (
                    <>
                      <Edge level="home" mark={<HomeMark place={home} />} onOpen={() => setAsked(alone ? null : { level: "home" })}>
                        <HomeName place={home} />
                      </Edge>
                      <Inner>
                        <BabaSheet
                          baba={sheetBaba}
                          inView={sheetBaba.babaId === activeBabaId}
                          onPick={pick}
                          onLeft={() => setAsked(alone ? null : { level: "home" })}
                        />
                      </Inner>
                    </>
                  )}
                </Inner>
              </>
            )}
          </Sheet>
        )}
      </div>
    </>
  )
}
