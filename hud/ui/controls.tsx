// The tooltip shared by the HUD and isolated React roots.
import type { ReactElement, ReactNode } from "react"
import { Tooltip } from "radix-ui"
import { Key } from "./key.tsx"
import { overlay } from "./layer.ts"

export function Hints({ children }: { children?: ReactNode }) {
  return (
    <Tooltip.Provider delayDuration={340} skipDelayDuration={180} disableHoverableContent>
      {children}
    </Tooltip.Provider>
  )
}

/** Says what a control does when the pointer or the focus rests on it. `note` says why it cannot now, in place of the key. */
export function Hint({
  label,
  shortcut,
  note,
  children,
}: {
  label: string
  shortcut?: string
  note?: string
  children: ReactElement
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal container={overlay()}>
        <Tooltip.Content
          sideOffset={6}
          collisionPadding={8}
          data-slot="hint"
          className="z-[100] flex max-w-[90vw] items-center gap-2 rounded-lg border bg-popover px-2.5 py-1 text-xs text-popover-foreground shadow-popover"
        >
          <span className="truncate">{label}</span>
          {note ? (
            <span className="shrink-0 whitespace-nowrap text-muted-foreground">{note}</span>
          ) : (
            shortcut && (
              <Key
                of={shortcut}
                className="-mr-1 shrink-0 rounded-md bg-accent px-1.5 font-sans text-2xs whitespace-nowrap text-muted-foreground"
              />
            )
          )}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
