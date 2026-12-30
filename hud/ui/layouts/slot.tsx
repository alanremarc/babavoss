// A slot of a page layout, and the frame of what fills it.
import { createContext, useContext, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { misfit } from "../../core/layouts.ts"
import type { PageLayout, SlotLayout, SlotName } from "../../core/layouts.ts"
import { Bias } from "../bias.ts"
import type { BiasOf } from "../bias.ts"
import { cn } from "../cn.ts"
import { Safe } from "../layout.tsx"
import { useReturn, Leave } from "../return.ts"
import { Unsaved } from "../unsaved.tsx"
import type { UnsavedOf } from "../unsaved.tsx"

/** The slot around a layout, the object it shows, and the heading that scrolls with it. */
export const SlotPlace = createContext<{ name?: SlotName; place: string; heading?: ReactNode }>({ place: "" })

/** Holds one layout that fits, and says so when it does not. */
export function Slot({
  page,
  name,
  place,
  heading,
  children,
}: {
  page: PageLayout
  name: SlotName
  place: string
  /** The title of the object, for a page layout whose bar leaves it out. */
  heading?: ReactNode
  children?: ReactNode
}) {
  return (
    <SlotPlace value={{ name, place, heading }}>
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

/** What every slot layout is made of. */
export function Layout({
  name,
  bias,
  unsaved,
  className,
  children,
}: {
  name: SlotLayout
  unsaved?: UnsavedOf
  bias?: Omit<BiasOf, "layout">
  className?: string
  children?: ReactNode
}) {
  return (
    <div data-layout={name} className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col", className)}>
      <Bias value={{ ...bias, layout: name }}>{children}</Bias>
      {unsaved && <Unsaved {...unsaved} />}
    </div>
  )
}

/** The part of a layout that scrolls. It comes back to the row that was opened. */
export function Pane({ className, children }: { className?: string; children?: ReactNode }) {
  const pane = useRef<HTMLDivElement>(null)
  const { place } = useContext(SlotPlace)
  const leave = useReturn(pane, place)
  return (
    <div ref={pane} className={cn("pane flex-1", className)}>
      <Leave value={leave}>{children}</Leave>
    </div>
  )
}
