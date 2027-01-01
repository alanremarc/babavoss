// A slot of a page layout, and the frame of what fills it.
import { Children, createContext, Fragment, isValidElement, useContext, useLayoutEffect, useRef, useState } from "react"
import type { ComponentProps, ReactNode } from "react"
import { createPortal } from "react-dom"
import { misfit } from "../../core/layouts.ts"
import type { PageLayout, SlotLayout, SlotName } from "../../core/layouts.ts"
import { Bias } from "../bias.ts"
import type { BiasOf } from "../bias.ts"
import { cn } from "../cn.ts"
import { SearchField } from "../collection.tsx"
import { Safe } from "../layout.tsx"
import { useReturn, Leave } from "../return.ts"
import { ToolsOverlay } from "../scope-tools.tsx"
import { Toolbar } from "../toolbar.tsx"
import { Unsaved } from "../unsaved.tsx"
import type { UnsavedOf } from "../unsaved.tsx"

interface Place {
  name?: SlotName
  place: string
  /** What scrolls with the layout as its title. */
  heading?: ReactNode
  /** The bar that the page layout draws itself, and that takes the search of the layout. */
  bar?: SharedBar
  /** What the bar holds besides, when the layout draws it. */
  actions?: ReactNode
  refresh?: ReactNode
  /** Says that another layout stands between it and the slot. */
  nested?: boolean
}
/** The slot around a layout, and the object it shows. */
export const SlotPlace = createContext<Place>({ place: "" })

/** Holds one layout that fits, and says so when it does not. */
export function Slot({
  page,
  name,
  place,
  children,
  ...rest
}: Omit<Place, "nested"> & {
  page: PageLayout
  name: SlotName
  children?: ReactNode
}) {
  return (
    <SlotPlace value={{ name, place, ...rest }}>
      <Safe key={place}>
        <Fitting page={page} name={name}>
          {children}
        </Fitting>
      </Safe>
    </SlotPlace>
  )
}
function Fitting({ page, name, children }: { page: PageLayout; name: SlotName; children?: ReactNode }) {
  const host = useRef<HTMLDivElement>(null)
  const [wrong, setWrong] = useState<string>()
  // A part of the baba can bring its layout later, so the slot looks at what stands in it.
  useLayoutEffect(() => {
    const look = () =>
      setWrong(
        misfit(
          page,
          name,
          [...host.current!.children].map((c) => (c as HTMLElement).dataset.layout)
        )
      )
    look()
    const changes = new MutationObserver(look)
    changes.observe(host.current!, { childList: true })
    return () => changes.disconnect()
  }, [page, name])
  return (
    <>
      {wrong && (
        <p role="alert" className="px-3 py-2 text-base text-destructive select-text">
          {wrong}
        </p>
      )}
      <div ref={host} hidden={!!wrong} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {children}
      </div>
    </>
  )
}

type Part = "search" | "toolbar"
/** What a bar asks a search for: what is looked for, and how to look for something else. */
type Query = Pick<ComponentProps<typeof SearchField>, "search" | "onSearch">
interface Claim extends Partial<Query> {
  part: Part
}
interface SharedBar {
  /** Where the parts go, once the bar has room for them. */
  homes: Partial<Record<Part, HTMLElement | null>>
  /** Asks for that room, and returns what gives it back. */
  claim: (claim: Claim) => () => void
}
/** Stands in the bar for what a layout brings. For a search it has the same properties. */
function Home({ at }: { at: (home: HTMLElement | null) => void } & Partial<Query>) {
  return <div ref={at} className="contents" />
}
/** For a bar over a slot whose layouts come and go. It stays, and takes what the layout of the moment brings. */
export function useSharedBar() {
  const [claims, setClaims] = useState<readonly Claim[]>([])
  const [homes, setHomes] = useState<SharedBar["homes"]>({})
  const [stable] = useState(() => ({
    claim(claim: Claim) {
      setClaims((all) => [...all, claim])
      return () => setClaims((all) => all.filter((other) => other !== claim))
    },
    search: (search: HTMLElement | null) => setHomes((all) => ({ ...all, search })),
    toolbar: (toolbar: HTMLElement | null) => setHomes((all) => ({ ...all, toolbar })),
  }))
  function home(part: Part) {
    const claim = claims.find((claim) => claim.part === part)
    return claim && <Home at={stable[part]} search={claim.search} onSearch={claim.onSearch} />
  }
  return { bar: { homes, claim: stable.claim }, search: home("search"), toolbar: home("toolbar") }
}
function Handed({ bar, part, children }: { bar: SharedBar; part: Part; children?: ReactNode }) {
  const there = !!children
  const query = isValidElement<Query>(children) ? children.props : undefined
  const latest = useRef(query)
  useLayoutEffect(() => {
    latest.current = query
  })
  useLayoutEffect(() => {
    if (there) return bar.claim({ part, search: query?.search, onSearch: (next) => latest.current?.onSearch(next) })
  }, [there, query?.search])
  const home = bar.homes[part]
  return there && home ? createPortal(children, home) : null
}

/** Takes the search and the toolbar out of what stands over a layout. Anything else is `still`. */
function parted(top: ReactNode) {
  const fragment = isValidElement<{ children?: ReactNode }>(top) && top.type === Fragment
  const all = Children.toArray(fragment ? top.props.children : top)
  const is = (type: unknown) => (child: ReactNode) => isValidElement(child) && child.type === type
  const search = all.find(is(SearchField))
  const toolbar = all.find(is(Toolbar))
  if (!search && !toolbar) return { still: top }
  const rest = all.filter((child) => child !== search && child !== toolbar)
  return { search, toolbar, still: rest.length ? rest : undefined }
}
/**
 * What a layout keeps over its content. `floats` says that there is a bar of its own, `still` is what stands above the
 * content, and `body` puts the bar over both.
 */
export function useTop(top: ReactNode, actions?: ReactNode) {
  const slot = useContext(SlotPlace)
  const { search, toolbar, still } = slot.name && !slot.nested ? parted(top) : { still: top }
  const { bar } = slot
  const floats = !bar && !!(search || toolbar)
  const body = (children: ReactNode) =>
    bar ? (
      <>
        <Handed bar={bar} part="search">
          {search}
        </Handed>
        <Handed bar={bar} part="toolbar">
          {toolbar}
        </Handed>
        {children}
      </>
    ) : (
      <div data-tools-body className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {floats && (
          <ToolsOverlay search={search} toolbar={toolbar} actions={actions ?? slot.actions} refresh={slot.refresh} />
        )}
        {children}
      </div>
    )
  return { floats, still, body }
}

/** What every slot layout is made of. */
export function Layout({
  name,
  bias,
  unsaved,
  className,
  children,
  ...rest
}: {
  name: SlotLayout
  /** Keeps the whole layout below the bar over it. */
  "data-tools-pad"?: boolean
  unsaved?: UnsavedOf
  bias?: Omit<BiasOf, "layout">
  className?: string
  children?: ReactNode
}) {
  const slot = useContext(SlotPlace)
  return (
    <div
      data-layout={name}
      // The bar over the layout around it is none of its own.
      data-tools-body={slot.nested || undefined}
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col", className)}
      {...rest}
    >
      <SlotPlace value={{ name: slot.name, place: slot.place, nested: true }}>
        <Bias value={{ ...bias, layout: name }}>{children}</Bias>
      </SlotPlace>
      {unsaved && <Unsaved {...unsaved} />}
    </div>
  )
}

/** The part of a layout that scrolls. It comes back to the row that was opened. */
export function Pane({
  under = true,
  className,
  children,
}: {
  /** Lets it pass under the bar. Something that stands still above it takes that room otherwise. */
  under?: boolean
  className?: string
  children?: ReactNode
}) {
  const pane = useRef<HTMLDivElement>(null)
  const { place } = useContext(SlotPlace)
  const leave = useReturn(pane, place)
  return (
    <div ref={pane} data-tools-pane={under || undefined} className={cn("pane flex-1", className)}>
      <Leave value={leave}>{children}</Leave>
    </div>
  )
}
