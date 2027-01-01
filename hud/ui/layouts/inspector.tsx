// What belongs to the work and changes with it: its properties, or what is said in it.
import { useRef } from "react"
import type { ReactNode } from "react"
import { Bias } from "../bias.ts"
import { cn } from "../cn.ts"
import { ToolsToggle } from "../scope-tools.tsx"
import { inSight } from "../scroll-fade.ts"
import type { UnsavedOf } from "../unsaved.tsx"
import { Layout, Pane, useTop } from "./slot.tsx"

interface InspectorProps {
  title: string
  /** Buttons at the end of the title, for what the inspector shows. */
  actions?: ReactNode
  /** A `SearchField` or a `Toolbar` floats over it. Anything else, such as a `Segmented` between two inspectors, stays above it. */
  top?: ReactNode
  /** What is typed and not saved. A bar over its end saves or discards it. */
  unsaved?: UnsavedOf
  children?: ReactNode
}
function Frame({
  top: { floats, still, body },
  title,
  actions,
  children,
}: Pick<InspectorProps, "title" | "actions" | "children"> & { top: ReturnType<typeof useTop> }) {
  return (
    <>
      <div className="flex h-10 shrink-0 items-center gap-0.5 pr-1.5 pl-3.5">
        <h2 className="min-w-0 truncate text-base font-medium tracking-normal">{title}</h2>
        {floats ? (
          <ToolsToggle />
        ) : (
          <Bias value={{ layout: "Bar" }}>
            <div className="ml-auto flex shrink-0 items-center [&_[data-size=icon]]:size-7 [&_[data-size=icon]_svg]:size-3.5">
              {actions}
            </div>
          </Bias>
        )}
      </div>
      {body(
        <>
          {still && (
            <div data-tools-pad className="grid shrink-0 gap-1.5 px-2.5 pb-2">
              {still}
            </div>
          )}
          {children}
        </>
      )}
    </>
  )
}

/** For what the person sets on the work. Lead with `Section` and `Field`. Their controls look like text until they are used. */
export function Properties({ title, actions, top, unsaved, children }: InspectorProps) {
  const over = useTop(top, actions)
  return (
    <Layout name="Properties" bias={{ dense: true }} unsaved={unsaved}>
      <Frame top={over} title={title} actions={actions}>
        <Pane under={!over.still} className={cn("px-1", unsaved?.count ? "pb-16" : "pb-6")}>
          <div className="grid gap-4">{children}</div>
        </Pane>
      </Frame>
    </Layout>
  )
}

/** For what is said in the work, line by line. Lead with `Rows`. The `selected` one stays in view until the person scrolls away. */
export function Transcript({ title, actions, top, unsaved, children }: InspectorProps) {
  const over = useTop(top, actions)
  const follow = useRef(true)
  const box = useRef<HTMLDivElement>(null)
  const leave = () => (follow.current = false)
  // It goes on once the current line is in view again.
  function back() {
    const sight = inSight(box.current!.querySelector(".pane")!)
    const line = box.current!.querySelector("[aria-current]")?.getBoundingClientRect()
    if (line && line.bottom > sight.top && line.top < sight.bottom) follow.current = true
  }
  return (
    <Layout name="Transcript" bias={{ dense: true, follow }} unsaved={unsaved}>
      <Frame top={over} title={title} actions={actions}>
        <div
          ref={box}
          className="flex min-h-0 flex-1 flex-col"
          onWheel={leave}
          onTouchMove={leave}
          // The end of a scroll does not bubble.
          onScrollEndCapture={back}
          onClick={(e) => {
            if ((e.target as Element).closest("[data-object]")) follow.current = true
          }}
        >
          <Pane under={!over.still} className={cn("px-1", unsaved?.count ? "pb-16" : "pb-6")}>
            {children}
          </Pane>
        </div>
      </Frame>
    </Layout>
  )
}
