// The page layout for making and checking one work: what leads to it, the work, what belongs to it, and its parts.
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { ChevronLeft, PanelLeft, PanelRight } from "lucide-react"
import { update } from "../../adapters/baba.ts"
import { Bias } from "../../ui/bias.ts"
import { Button } from "../../ui/button.tsx"
import { cn } from "../../ui/cn.ts"
import { Slot } from "../../ui/layouts/slot.tsx"
import { Mark } from "../../ui/mark.tsx"
import { moveRows } from "../../ui/rows.tsx"
import { ReadAgain, ReadNotes } from "../../ui/screen.tsx"
import type { Read } from "../../ui/screen.tsx"
import { Edge } from "../edge.tsx"
import { keepPanel, panelState } from "../panels.ts"
import type { PanelName } from "../panels.ts"
import { usePath } from "../path.ts"
import type { Named, Step } from "../path.ts"

export type StudioLevel = Step<StudioView>
/** What one object puts into the slots. */
export interface StudioView extends Named {
  /** One quiet fact after the title. */
  detail?: ReactNode
  actions?: ReactNode
  /** A `Toolbar` for the work, such as the choice between its views. */
  toolbar?: ReactNode
  /** What this object reads. It gets the refresh button, the progress and the errors. */
  reads?: Read | readonly Read[]
  /** `Outline` or `List`: what leads to the levels below. It stays while they are open. */
  side?: ReactNode
  /** `Stage`, `Document` or `List`. Beside a `side` that is the way in, it is what stands there before anything is chosen. */
  work?: ReactNode
  /** A `Stage` that stays loaded while `work` shows something else of the object. Without `work` it is what is seen. */
  stage?: ReactNode
  /**
   * Says that it was chosen in the work of the level above, such as a row of a `List`. That work stays, and the
   * `inspector` of this level opens at every width. Hiding it goes back.
   */
  beside?: boolean
  /** `Properties` or `Transcript`: what belongs to the work. The person can hide it. */
  inspector?: ReactNode
  /** `Strip` or `Transport`: what stays under the work. */
  dock?: ReactNode
}

type Width = "narrow" | "middle" | "wide"
const widthOf = (px: number): Width => (px < 720 ? "narrow" : px < 1080 ? "middle" : "wide")
const icons = "[&_[data-size=icon]]:size-7 [&_[data-size=icon]_svg]:size-3.5"
/** The arrows that lead up and the buttons that hide a panel are the same everywhere. */
function Up({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon" hint={"Back to " + label} onClick={onClick}>
      <ChevronLeft />
    </Button>
  )
}

/**
 * The work on a sheet, with the ways to it, its properties and its parts around it. Each level fills the slots for one
 * object, and the innermost one is the work. In a narrow place the slots take turns.
 */
export function Studio({ id, levels }: { id: string; levels: readonly StudioLevel[] }) {
  const root = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [width, setWidth] = useState(() => widthOf(innerWidth))
  const [side, setSide] = useState(panelState("side"))
  const [inspector, setInspector] = useState(panelState("inspector"))
  /** Where the inspector was asked for in a place too narrow to keep it. */
  const [asked, setAsked] = useState<string>()
  const { shown, now, last, leave, backFrom, place } = usePath(levels)
  const here = place(last)
  const host = shown.findLastIndex((view) => view.side)
  const of = shown[host]
  /** The level whose work is seen. What was chosen beside it only brings an inspector. */
  const seen = Math.max(
    0,
    shown.findLastIndex((view) => !view.beside)
  )
  const main = shown[seen]!
  const chosen = seen < last

  // Follows the place and not the window, because a view can stand inside another one.
  useLayoutEffect(() => {
    const measure = () => setWidth(widthOf(root.current!.clientWidth))
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(root.current!)
    return () => sizes.disconnect()
  }, [])

  const wide = width === "wide"
  const narrow = width === "narrow"
  const inspecting = chosen || (!!now.inspector && (wide ? !inspector.hidden : asked === here))
  const sided = !!of && (narrow ? host === last && !inspecting : !side.hidden && (wide || !inspecting))
  const working = !narrow || !sided
  const inspectorBeside = inspecting && !narrow

  function keep(name: PanelName, hidden: boolean) {
    const next = { ...(name === "side" ? side : inspector), hidden }
    keepPanel(name, next)
    ;(name === "side" ? setSide : setInspector)(next)
  }
  function toggleSide() {
    if (!wide && inspecting) {
      toggleInspector()
      if (side.hidden) keep("side", false)
    } else keep("side", !side.hidden)
  }
  function toggleInspector() {
    if (chosen) update(leave(seen + 1))
    else if (wide) keep("inspector", !inspector.hidden)
    else setAsked(inspecting ? undefined : here)
  }
  useEffect(() => {
    function press(e: KeyboardEvent) {
      if (e.defaultPrevented || e.key.toLowerCase() !== "b" || !(e.ctrlKey || e.metaKey) || e.shiftKey) return
      if (e.altKey ? !now.inspector : !of || narrow) return
      e.preventDefault()
      e.altKey ? toggleInspector() : toggleSide()
    }
    window.addEventListener("keydown", press)
    return () => window.removeEventListener("keydown", press)
  })

  // What was chosen beside the work keeps the focus. Otherwise the title of the new work, or the way that is back, gets it.
  // The row that opened an inspector gets the focus back.
  const before = useRef({ here, at: place(seen), chosen })
  const opener = useRef<HTMLElement>(undefined)
  useLayoutEffect(() => {
    const was = before.current
    if (was.here === here) return
    before.current = { here, at: place(seen), chosen }
    const active = document.activeElement
    if (chosen && active?.matches("main [data-object]")) opener.current = active as HTMLElement
    if (was.at === before.current.at && (chosen || was.chosen)) {
      if (!chosen) opener.current?.focus({ preventScroll: true })
      else if (narrow) heading.current?.focus({ preventScroll: true })
    } else if (narrow && sided)
      root
        .current!.querySelector<HTMLElement>("aside [role=tree], aside [aria-current=true]")
        ?.focus({ preventScroll: true })
    else if (!active?.closest("aside, [data-layout=Strip]") || narrow) heading.current?.focus({ preventScroll: true })
  }, [here, narrow, sided])

  const at = place(seen)
  const reads = [main.reads, chosen && now.reads].flatMap((r) => r || [])
  const columns = [
    sided && !narrow && { area: "side", size: side.width + "px" },
    { area: "main", size: "minmax(0, 1fr)" },
    inspectorBeside && { area: "inspector", size: inspector.width + "px" },
  ].filter((column) => !!column)
  const line = (main: string) => `"${columns.map((c) => (c.area === "main" ? main : c.area)).join(" ")}"`
  const up = narrow ? backFrom(last) : !sided || seen > host + 1 ? backFrom(seen) : undefined
  const sideToggle = (
    <Button
      variant="ghost"
      size="icon"
      hint={sided ? "Hide the side" : "Show the side"}
      shortcut="Ctrl B"
      onClick={toggleSide}
    >
      <PanelLeft />
    </Button>
  )
  const nothing = !main.work && !main.stage && !main.dock && host === last
  /** The side already says whose work this is, as long as nothing was chosen in it. */
  const named = sided && !narrow && host === last
  /** Whether the side tells about its reads itself, because the bar belongs to another object or is out of sight. */
  const alone = narrow || host < seen || nothing
  return (
    <div
      ref={root}
      data-page-layout="Studio"
      className="grid h-full min-h-0 min-w-0 gap-x-1.5 bg-well p-1.5"
      style={{
        gridTemplateColumns: columns.map((c) => c.size).join(" "),
        gridTemplateRows: "auto minmax(0, 1fr) auto",
        gridTemplateAreas:
          narrow && sided ? '"side" "side" "side"' : [line("bar"), line("work"), line("dock")].join(" "),
      }}
    >
      {of && (
        <aside
          aria-label={of.title}
          hidden={!sided}
          className="relative flex min-h-0 min-w-0 flex-col"
          style={{ gridArea: "side" }}
          onKeyDown={moveRows}
        >
          <div className={cn("flex h-10 shrink-0 items-center gap-0.5 pl-0.5", icons)}>
            {host > 0 ? <Up {...backFrom(host)!} /> : <Mark id={id} className="mx-1.5 size-4.5 shrink-0" />}
            <button
              type="button"
              aria-current={host === last ? "page" : undefined}
              disabled={host === last}
              onClick={() => update(leave(host + 1))}
              title={of.title}
              className="flex h-7 min-w-0 items-center rounded-lg px-1.5 text-base font-semibold enabled:hover:bg-muted"
            >
              <span className="truncate">{of.title}</span>
            </button>
            <div className="ml-auto flex shrink-0 items-center">
              {narrow && <Bias value={{ layout: "Bar" }}>{of.actions}</Bias>}
              {alone && <ReadAgain reads={of.reads} />}
              {!narrow && sideToggle}
            </div>
          </div>
          {alone && <ReadNotes reads={of.reads} shown={!!of.side} className="px-2.5 pb-2" />}
          <Slot page="Studio" name="side" place={place(host)}>
            {of.side}
          </Slot>
          {!narrow && (
            <Edge
              label="Width of the side"
              at="right"
              width={side.width}
              onWidth={(width) => setSide({ ...side, width })}
              onEnd={(width) => keepPanel("side", { ...side, width })}
            />
          )}
        </aside>
      )}
      <header hidden={!working} className="sheet @container min-w-0 rounded-t-xl" style={{ gridArea: "bar" }}>
        <div className={cn("flex min-h-10 flex-wrap items-center gap-x-1 pr-1.5", icons)}>
          <div className="flex h-10 min-w-32 flex-1 items-center gap-0.5 pl-1.5">
            {of && !sided && !narrow && sideToggle}
            {up && <Up {...up} />}
            {!of && !seen && !up && <Mark id={id} className="mx-1.5 size-4.5 shrink-0" />}
            {!nothing && (
              <h1
                ref={heading}
                tabIndex={-1}
                title={main.title}
                className={cn(
                  "min-w-0 shrink truncate px-1.5 text-base font-semibold tracking-normal outline-none",
                  named && "sr-only"
                )}
              >
                {main.title}
              </h1>
            )}
            {main.detail && !nothing && (
              <div className="min-w-0 flex-1 shrink-[9999] truncate text-sm text-muted-foreground tabular-nums">
                {main.detail}
              </div>
            )}
          </div>
          {main.toolbar && (
            <div className="order-last min-w-0 basis-full @lg:order-none @lg:basis-auto [&_[role=toolbar]]:px-1">
              {main.toolbar}
            </div>
          )}
          <Bias value={{ layout: "Bar" }}>
            <div className="flex shrink-0 items-center">
              {main.actions}
              {!nothing && <ReadAgain reads={reads} />}
              {now.inspector && (
                <Button
                  variant="ghost"
                  size="icon"
                  hint={inspecting ? "Hide the inspector" : "Show the inspector"}
                  shortcut="Ctrl Alt B"
                  pressed={inspecting}
                  onClick={toggleInspector}
                >
                  <PanelRight />
                </Button>
              )}
            </div>
          </Bias>
        </div>
        {!nothing && <ReadNotes reads={reads} shown={!!(main.work || main.stage)} className="px-3.5 pb-2" />}
      </header>
      <main
        // Out of sight it stays loaded, such as a page that plays.
        hidden={!working || (narrow && inspecting)}
        className="sheet flex min-h-0 min-w-0 flex-col overflow-hidden rounded-b-xl"
        style={{ gridArea: "work" }}
        onKeyDown={moveRows}
      >
        {main.stage && (
          <div hidden={!!main.work} className="flex min-h-0 min-w-0 flex-1 flex-col">
            <Slot page="Studio" name="work" place={at}>
              {main.stage}
            </Slot>
          </div>
        )}
        {(main.work || !main.stage) && (
          <Slot page="Studio" name="work" place={at}>
            {main.work}
          </Slot>
        )}
      </main>
      {now.inspector && (
        <section
          aria-label="Inspector"
          hidden={!inspecting}
          className={cn("relative flex min-h-0 min-w-0 flex-col", narrow && "sheet rounded-b-xl")}
          style={{ gridArea: narrow ? "work" : "inspector" }}
          onKeyDown={moveRows}
        >
          <Slot page="Studio" name="inspector" place={here}>
            {now.inspector}
          </Slot>
          {!narrow && (
            <Edge
              label="Width of the inspector"
              at="left"
              width={inspector.width}
              onWidth={(width) => setInspector({ ...inspector, width })}
              onEnd={(width) => keepPanel("inspector", { ...inspector, width })}
            />
          )}
        </section>
      )}
      {main.dock && (
        <div
          hidden={!working}
          // The avatar of the HUD rests in the lower left corner.
          className={cn("flex min-w-0 pt-1.5", !(sided && !narrow) && "pl-12 pointer-coarse:pl-14")}
          style={{ gridArea: "dock" }}
        >
          <Slot page="Studio" name="dock" place={at}>
            {main.dock}
          </Slot>
        </div>
      )}
    </div>
  )
}
