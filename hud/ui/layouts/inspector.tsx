// What belongs to the work and changes with it: its properties, or what is said in it.
import { useRef } from "react"
import type { ReactNode } from "react"
import { Bias } from "../bias.ts"
import { cn } from "../cn.ts"
import type { UnsavedOf } from "../unsaved.tsx"
import { Layout, Pane } from "./slot.tsx"

interface InspectorProps {
  title: string
  /** Buttons at the end of the title, before the one that hides the inspector. */
  actions?: ReactNode
  /** What stays above it, such as a `Segmented` between two inspectors. */
  top?: ReactNode
  /** What is typed and not saved. A bar over its end saves or discards it. */
  unsaved?: UnsavedOf
  children?: ReactNode
}
function Head({ title, actions, top }: Omit<InspectorProps, "children" | "unsaved">) {
  return (
    <>
      <div className="flex h-10 shrink-0 items-center gap-1 pr-[var(--head-end,0.375rem)] pl-3.5">
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold tracking-normal">{title}</h2>
        <Bias value={{ layout: "Bar" }}>
          <div className="flex shrink-0 items-center [&_[data-size=icon]]:size-7 [&_[data-size=icon]_svg]:size-3.5">
            {actions}
          </div>
        </Bias>
      </div>
      {top && <div className="grid shrink-0 gap-1.5 px-2.5 pb-2">{top}</div>}
    </>
  )
}

/** For what the person sets on the work. Lead with `Section` and `Field`. Their controls look like text until they are used. */
export function Properties({ unsaved, children, ...head }: InspectorProps) {
  return (
    <Layout name="Properties" bias={{ dense: true }} unsaved={unsaved}>
      <Head {...head} />
      <Pane className={cn("px-1", unsaved?.count ? "pb-16" : "pb-6")}>
        <div className="grid gap-4">{children}</div>
      </Pane>
    </Layout>
  )
}

/** For what is said in the work, line by line. Lead with `Rows`. The `selected` one stays in view until the person scrolls away. */
export function Transcript({ unsaved, children, ...head }: InspectorProps) {
  const follow = useRef(true)
  const box = useRef<HTMLDivElement>(null)
  const leave = () => (follow.current = false)
  // It goes on once the current line is in view again.
  function back() {
    const pane = box.current!.querySelector(".pane")!.getBoundingClientRect()
    const line = box.current!.querySelector("[aria-current]")?.getBoundingClientRect()
    if (line && line.bottom > pane.top && line.top < pane.bottom) follow.current = true
  }
  return (
    <Layout name="Transcript" bias={{ dense: true, follow }} unsaved={unsaved}>
      <Head {...head} />
      <div
        ref={box}
        className="flex min-h-0 flex-1 flex-col"
        onWheel={leave}
        onTouchMove={leave}
        onScrollEnd={back}
        onClick={(e) => {
          if ((e.target as Element).closest("[data-object]")) follow.current = true
        }}
      >
        <Pane className={cn("px-1", unsaved?.count ? "pb-16" : "pb-6")}>{children}</Pane>
      </div>
    </Layout>
  )
}
