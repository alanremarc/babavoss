// The HUD at rest: the faces of the voss, the home and the baba in view, with their words beside them

import { Fragment, type ReactNode, useState } from "react"
import { cn } from "babavoss/ui"
import { RING } from "../parts/ring.ts"
import { Menu, type MenuOf } from "./menu.tsx"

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
export function Rest({ steps }: { readonly steps: readonly RestStep[] }) {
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
