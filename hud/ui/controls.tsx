// The tooltip shared by the HUD and isolated React roots.
import type { ReactElement, ReactNode } from "react"
import { Tooltip } from "radix-ui"

export function Hints({ children }: { children?: ReactNode }) {
  return (
    <Tooltip.Provider delayDuration={340} skipDelayDuration={180}>
      {children}
    </Tooltip.Provider>
  )
}

/** Says what a control does when the pointer or the focus rests on it. */
export function Hint({ label, shortcut, children }: { label: string; shortcut?: string; children: ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          sideOffset={6}
          collisionPadding={8}
          className="z-[100] flex max-w-[90vw] items-center gap-2 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground shadow-popover"
        >
          <span className="truncate">{label}</span>
          {shortcut && <kbd className="shrink-0 whitespace-nowrap font-sans text-2xs opacity-70">{shortcut}</kbd>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
