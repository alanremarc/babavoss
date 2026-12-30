// Settings that are tried out while the work is in view.
import { useState } from "react"
import type { ReactNode } from "react"
import { SlidersHorizontal } from "lucide-react"
import { useDeclared } from "./actions.ts"
import { Bias, useBias } from "./bias.ts"
import { Button } from "./button.tsx"
import type { ButtonProps } from "./button.tsx"
import type { Icon } from "./menu.tsx"
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx"

const look = { layout: "Properties", dense: true } as const

/** A button that opens settings and keeps them open while they are changed. Put `Field` and `Section` in it, as in `Properties`. */
export function Settings({
  label,
  icon = SlidersHorizontal,
  size,
  pressed,
  children,
}: {
  label: string
  icon?: Icon
  /** `icon-sm` for the title of a `Section`, `icon` beside a `SearchField`. */
  size?: ButtonProps["size"]
  /** Keeps the button down while the settings are not the usual ones, such as a filter that is on. */
  pressed?: boolean
  children?: ReactNode
}) {
  const { layout } = useBias()
  const bar = layout === "Bar" || layout === "Strip" || layout === "Transport"
  const [open, setOpen] = useState(false)
  useDeclared([{ label, icon, run: () => setOpen(true) }])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          icon={icon}
          variant={bar || size ? undefined : "outline"}
          size={size}
          hint={size?.startsWith("icon") ? label : undefined}
          pressed={pressed}
        >
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        aria-label={label}
        // A field without a section lines up with those in one.
        className="w-80 gap-3 px-1 py-2.5 [&>:not(section,[data-slot=rows])]:px-2.5"
      >
        <Bias value={look}>{children}</Bias>
      </PopoverContent>
    </Popover>
  )
}
