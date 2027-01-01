// A bar of controls that act on what stands below it.
import type { ComponentProps, KeyboardEvent } from "react"
import { Bias } from "./bias.ts"
import { cn } from "./cn.ts"

/**
 * Controls in one line. The arrows move between them. When they do not fit, the line scrolls and keeps its height. As the
 * `toolbar` of a page layout they float over the work and fold into a popover instead, together with the actions.
 */
export function Toolbar({ label, className, children, ...rest }: ComponentProps<"div"> & { label: string }) {
  function move(e: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!step || e.defaultPrevented || (e.target as Element).matches("input, textarea, [role=radio]")) return
    const controls = [...e.currentTarget.querySelectorAll<HTMLElement>("button:enabled, a[href], input")]
    const next = controls[controls.indexOf(e.target as HTMLElement) + step]
    if (!next) return
    e.preventDefault()
    next.focus()
  }
  return (
    <div
      role="toolbar"
      aria-label={label}
      onKeyDown={move}
      className={cn(
        "scroll-fade flex h-(--toolbar) shrink-0 [scrollbar-width:none] items-center gap-1 overflow-x-auto px-2.5 text-base *:shrink-0 [&_[data-size=icon]]:size-(--tool) [&_[data-size=icon]_svg]:size-3.5",
        className
      )}
      {...rest}
    >
      <Bias value={bar}>{children}</Bias>
    </div>
  )
}
const bar = { layout: "Bar" } as const

/** Sets the controls after it apart. With `grow` it pushes them to the end. */
export function Divider({ grow = false }: { grow?: boolean }) {
  return grow ? (
    <span aria-hidden className="min-w-2 flex-1 shrink!" />
  ) : (
    <span role="separator" aria-orientation="vertical" className="mx-1 h-4 w-px bg-border" />
  )
}
