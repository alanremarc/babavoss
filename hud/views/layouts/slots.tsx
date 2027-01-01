// What the page layouts share: the way down the levels, the slots, and which of them stand beside each other at a width.
import { useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { ChevronLeft, PanelLeft, PanelRight } from "lucide-react"
import { Action } from "../../ui/action.tsx"
import { useActions } from "../../ui/actions.ts"
import { Bias } from "../../ui/bias.ts"
import { Button } from "../../ui/button.tsx"
import { cn } from "../../ui/cn.ts"
import { Slot, useSharedBar } from "../../ui/layouts/slot.tsx"
import { Document } from "../../ui/layouts/work.tsx"
import { Corner } from "../../ui/notices.tsx"
import { moveRows } from "../../ui/rows.tsx"
import { ReadAgain, ReadNotes } from "../../ui/reads.tsx"
import type { Read } from "../../ui/reads.tsx"
import { ScopeTools, ToolsOverlay, ToolsToggle, WithoutTools } from "../../ui/scope-tools.tsx"
import { SelectionMenu, SelectionScope } from "../../ui/selection-menu.tsx"
import type { PageLayout } from "../../core/layouts.ts"
import { Edge } from "../edge.tsx"
import { barFolded, keepBar, keepPanel, panelState } from "../panels.ts"
import type { PanelName, PanelState, ScopeName } from "../panels.ts"
import { usePath } from "../path.ts"
import type { Named, Step } from "../path.ts"
import { ContentBar } from "./content-bar.tsx"

/** What one object can put into the slots of any page layout. Each layout offers those it has. */
export interface SlotsView extends Named {
  detail?: ReactNode
  actions?: ReactNode
  toolbar?: ReactNode
  reads?: Read | readonly Read[]
  side?: ReactNode
  scope?: ReactNode
  work?: ReactNode
  stage?: ReactNode
  beside?: boolean
  inspector?: ReactNode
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

/** A title and what stands under it, with one bar that the person can fold away. */
function Scope({ name, children }: { name: ScopeName; children: ReactNode }) {
  return (
    <ScopeTools scope={name} initiallyCollapsed={barFolded(name)} onCollapse={(next) => keepBar(name, next)}>
      {children}
    </ScopeTools>
  )
}

/** Whether a level leaves something out only because the first answer is not there yet. The place stays then. */
function comes(what: "side" | "scope", view: SlotsView) {
  const reads = [view.reads].flatMap((r) => r || [])
  return what in view && !view[what] && reads.some((r) => r.busy && r.data === undefined && !r.error)
}

/** Fills the slots of a page layout from the open levels. */
export function Slots({ page, levels }: { page: PageLayout; levels: readonly Step<SlotsView>[] }) {
  const root = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [width, setWidth] = useState(() => widthOf(innerWidth))
  const [side, setSide] = useState(panelState("side"))
  const [inspector, setInspector] = useState(panelState("inspector"))
  /** Where the inspector was asked for in a place too narrow to keep it. */
  const [asked, setAsked] = useState<string>()
  const { shown, now, last, end, backFrom, place } = usePath(levels, width !== "narrow")
  const here = place(last)
  const host = shown.findLastIndex((view) => view.side || comes("side", view))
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

  function keep(name: PanelName, next: PanelState) {
    keepPanel(name, next)
    ;(name === "side" ? setSide : setInspector)(next)
  }
  function toggleSide() {
    if (!wide && inspecting) {
      toggleInspector()
      if (side.hidden) keep("side", { ...side, hidden: false })
    } else keep("side", { ...side, hidden: !side.hidden })
  }
  function toggleInspector() {
    if (chosen) end(seen + 1)
    else if (wide) keep("inspector", { ...inspector, hidden: !inspector.hidden })
    else setAsked(inspecting ? undefined : here)
  }
  const [sideAction, inspectorAction] = useActions([
    {
      label: sided ? "Hide the side" : "Show the side",
      icon: PanelLeft,
      shortcut: "mod+b",
      disabled: !of || narrow,
      run: toggleSide,
    },
    {
      label: inspecting ? "Hide the inspector" : "Show the inspector",
      icon: PanelRight,
      shortcut: "mod+alt+b",
      disabled: !now.inspector,
      run: toggleInspector,
    },
  ])

  // What was chosen beside the work keeps the focus. Otherwise the title of the new work, or the way that is back, gets it.
  // The row that opened an inspector gets the focus back.
  const before = useRef({ here, at: place(seen), work: place(seen, true), chosen })
  const opener = useRef<HTMLElement>(undefined)
  useLayoutEffect(() => {
    const was = before.current
    if (was.here === here) return
    before.current = { here, at: place(seen), work: place(seen, true), chosen }
    const active = document.activeElement
    if (chosen && active?.matches("main [data-object]")) opener.current = active as HTMLElement
    if (was.at === before.current.at && (chosen || was.chosen)) {
      if (!chosen) opener.current?.focus({ preventScroll: true })
      else if (narrow) heading.current?.focus({ preventScroll: true })
    } else if (narrow && sided)
      root
        .current!.querySelector<HTMLElement>("aside [role=tree], aside [aria-current=true]")
        ?.focus({ preventScroll: true })
    // A list that is back has already given it to the row that was opened.
    else if (active?.matches("main [data-object]")) return
    // A page that runs on may itself have gone to the next object, and goes on being used.
    else if (was.work === before.current.work && active?.closest("main")) return
    else if (!active?.closest("aside, [data-layout=Strip]") || narrow) heading.current?.focus({ preventScroll: true })
  }, [here, narrow, sided])

  const at = place(seen)
  /** The same, but a level that keeps its work has one place for all its objects. */
  const work = place(seen, true)
  const reads = [main.reads, chosen && now.reads].flatMap((r) => r || [])
  const shared = useSharedBar()
  /** Whether a bar floats over the work. Then it holds what otherwise stands in the title line. */
  const floats = !!main.toolbar || !!shared.search || !!shared.toolbar
  /** In a narrow place the inspector stands over the work and its bar. */
  const covered = narrow && inspecting
  const columns = [
    sided && !narrow && { area: "side", size: side.width + 6 + "px" },
    { area: "main", size: "minmax(0, 1fr)" },
    inspectorBeside && { area: "inspector", size: inspector.width + "px" },
  ].filter((column) => !!column)
  const line = (main: string) => `"${columns.map((c) => (c.area === "main" ? main : c.area)).join(" ")}"`
  const up = narrow ? backFrom(last) : !sided || seen > host + 1 ? backFrom(seen) : undefined
  // The buttons that hide a panel stay where they are while it comes and goes. The bars leave room for them.
  const sideButton = !!of && !narrow
  const inspectorButton = !!now.inspector
  /** The side already says whose work this is, as long as nothing was chosen in it. */
  const named = sided && !narrow && host === last && !floats
  const column = page === "Column"
  /** A column has one object at a time. Its bar leads up, and then its title has room over the content. */
  const over = column && !!up
  const title = (
    <h1
      ref={heading}
      tabIndex={-1}
      title={over ? undefined : main.title}
      className={cn(
        "font-semibold tracking-normal outline-none",
        over ? "text-lg [overflow-wrap:anywhere]" : "min-w-0 shrink truncate px-1.5 text-base",
        !over && !up && (!of || sided || narrow) && "ml-1.5",
        named && "sr-only"
      )}
    >
      {main.title}
    </h1>
  )
  const refresh = <ReadAgain reads={reads} />
  const nothing = !main.work && !main.stage && !main.dock && host === last
  /** Whether the side tells about its reads itself, because the bar belongs to another object or is out of sight. */
  const alone = narrow || host < seen || nothing
  const sideActions = narrow && of?.actions
  const sideRefresh = alone && of && <ReadAgain reads={of.reads} />
  return (
    <div
      ref={root}
      data-page-layout={page}
      className="relative grid h-full min-h-0 min-w-0 bg-well p-1.5"
      style={{
        gridTemplateColumns: columns.map((c) => c.size).join(" "),
        gridTemplateRows: "auto minmax(0, 1fr) auto",
        gridTemplateAreas:
          narrow && sided
            ? '"side" "side" "side"'
            : [line("bar").replace("inspector", "bar"), line("work"), line("dock")].join(" "),
      }}
    >
      {sideButton && (
        <div className={cn("absolute top-3 left-3 z-10 flex", icons)}>
          <Action size="icon" {...sideAction} />
        </div>
      )}
      {of && (
        <aside
          aria-label={of.title}
          data-tools-scope="side"
          hidden={!sided}
          className={cn("relative flex min-h-0 min-w-0 flex-col", !narrow && "mr-1.5")}
          style={{ gridArea: "side" }}
          onKeyDown={moveRows}
        >
          <Scope name="side">
            <div className={cn("flex h-10 shrink-0 items-center gap-0.5", narrow ? "pl-0.5" : "pl-1.5", icons)}>
              {sideButton && <span aria-hidden className="size-7 shrink-0" />}
              {host > 0 && <Up {...backFrom(host)!} />}
              {/* Without a button before it, it starts where the rows do. */}
              <div className={cn("flex min-w-0", !host && narrow && "ml-1.5")}>
                {of.scope ? (
                  <Bias value={{ layout: "Head" }}>{of.scope}</Bias>
                ) : (
                  !comes("scope", of) && (
                    <span title={of.title} className="truncate px-1.5 text-base font-semibold">
                      {of.title}
                    </span>
                  )
                )}
              </div>
              <ToolsToggle />
              <WithoutTools>
                <div className="ml-auto flex shrink-0 items-center">
                  {sideActions && <Bias value={{ layout: "Bar" }}>{sideActions}</Bias>}
                  {sideRefresh}
                </div>
              </WithoutTools>
            </div>
            {alone && <ReadNotes reads={of.reads} shown={!!of.side} className="px-3.5 pb-2" />}
            <SelectionScope>
              <Slot
                page={page}
                name="side"
                place={place(host)}
                actions={
                  <>
                    <SelectionMenu />
                    {sideActions}
                  </>
                }
                refresh={sideRefresh}
              >
                {of.side}
              </Slot>
            </SelectionScope>
          </Scope>
        </aside>
      )}
      {/* The open object is one sheet. What belongs to it stands inside, on the rows and columns of the page. */}
      <div
        hidden={!working}
        data-tools-scope="work"
        className="sheet grid min-h-0 min-w-0 grid-cols-subgrid grid-rows-subgrid overflow-hidden rounded-xl"
        style={{ gridArea: "1 / bar-start / -1 / -1" }}
      >
        <Scope name="work">
          <header
            className={cn("min-w-0", sideButton && !sided && "pl-7", inspectorButton && "pr-7", icons)}
            style={{ gridArea: "bar" }}
          >
            <ContentBar
              title={
                <>
                  {up && column ? (
                    <Button
                      variant="ghost"
                      className="min-w-0 shrink pr-3 pl-1.5 text-muted-foreground pointer-coarse:h-10"
                      aria-label={"Back to " + up.label}
                      onClick={up.onClick}
                    >
                      <ChevronLeft />
                      <span className="truncate">{up.label}</span>
                    </Button>
                  ) : (
                    up && <Up {...up} />
                  )}
                  {!nothing && !over && title}
                  {main.detail && !nothing && !over && (
                    <div className="min-w-0 flex-1 shrink-[9999] truncate text-sm text-muted-foreground tabular-nums">
                      {main.detail}
                    </div>
                  )}
                  {floats && !covered && <ToolsToggle />}
                </>
              }
              actions={(!floats || covered) && main.actions}
              refresh={(!floats || covered) && !nothing && refresh}
            />
            {!nothing && <ReadNotes reads={reads} shown={!!(main.work || main.stage)} className="px-4.5 pb-2" />}
          </header>
          {inspectorButton && (
            <div className={cn("absolute top-3 right-3 z-10 flex", icons)}>
              <Action size="icon" {...inspectorAction} pressed={inspecting} />
            </div>
          )}
          <main
            // Out of sight it stays loaded, such as a page that plays.
            hidden={covered}
            data-tools-body
            className="relative flex min-h-0 min-w-0 flex-col overflow-hidden"
            style={{ gridArea: "work" }}
            onKeyDown={moveRows}
          >
            {floats && (
              <ToolsOverlay
                search={shared.search}
                toolbar={
                  (main.toolbar || shared.toolbar) && (
                    <>
                      {main.toolbar}
                      {shared.toolbar}
                    </>
                  )
                }
                actions={!covered && main.actions}
                refresh={!covered && !nothing && refresh}
              />
            )}
            {main.stage && (
              <div hidden={!!main.work} className="flex min-h-0 min-w-0 flex-1 flex-col">
                <Slot page={page} name="work" place={work}>
                  {main.stage}
                </Slot>
              </div>
            )}
            {(main.work || !main.stage) && (
              <Slot
                page={page}
                name="work"
                place={work}
                bar={shared.bar}
                heading={
                  over && (
                    <header className="px-2.5">
                      {title}
                      {main.detail && <div className="text-base text-muted-foreground tabular-nums">{main.detail}</div>}
                    </header>
                  )
                }
              >
                {/* The title stands there also before the object is read, and when it is gone. */}
                {main.work || (column && <Document />)}
              </Slot>
            )}
          </main>
          {now.inspector && (
            <section
              aria-label="Inspector"
              data-tools-scope="inspector"
              hidden={!inspecting}
              className={cn("flex min-h-0 min-w-0 flex-col", !narrow && "border-l border-border-subtle")}
              style={{ gridArea: narrow ? "work" : "inspector" }}
              onKeyDown={moveRows}
            >
              <Scope name="inspector">
                <Slot page={page} name="inspector" place={here}>
                  {now.inspector}
                </Slot>
              </Scope>
            </section>
          )}
          {main.dock && (
            <div
              // The avatar of the HUD rests in the lower left corner.
              className={cn(
                "flex min-w-0 border-t border-border-subtle p-1.5",
                !(sided && !narrow) && "pl-12 pointer-coarse:pl-14"
              )}
              style={{ gridArea: "dock" }}
            >
              <Slot page={page} name="dock" place={at}>
                {main.dock}
              </Slot>
            </div>
          )}
        </Scope>
      </div>
      {sideButton && (sided || !inspecting || wide) && (
        <Edge
          label="Width of the side"
          at="right"
          className="inset-y-1.5"
          style={{ left: sided ? side.width + 5 : -1 }}
          state={side}
          onMove={setSide}
          onEnd={(next) => keep("side", next)}
        />
      )}
      {(inspectorBeside || (wide && now.inspector)) && (
        <Edge
          label="Width of the inspector"
          at="left"
          // Over the line between work and inspector, and under the header that both share.
          className="inset-y-0"
          style={{ gridRow: "2 / 4", right: inspectorBeside ? inspector.width + 2 : -1 }}
          // Something chosen is let go by its own button, and in a middle width the side waits for its place.
          fixed={chosen || !wide}
          state={{ ...inspector, hidden: !inspectorBeside }}
          onMove={setInspector}
          onEnd={(next) => keep("inspector", next)}
        />
      )}
      <Corner
        // In a narrow place it leaves the avatar of the HUD free where no dock does.
        className={cn(
          "self-end justify-self-stretch p-2.5",
          narrow && (sided || !main.dock) && "pl-14",
          // There the bar of unsaved work stands in the same place.
          narrow && inspecting && "[[data-page-layout]:has([data-slot=unsaved])>&]:pb-14"
        )}
        area={narrow && sided ? "side" : "work"}
      />
    </div>
  )
}
