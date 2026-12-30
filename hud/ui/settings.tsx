// Settings that are tried out while the work is in view.
import type { ReactNode } from "react"
import { SlidersHorizontal } from "lucide-react"
import { Bias, useBias } from "./bias.ts"
import { Button } from "./button.tsx"
import type { Icon } from "./menu.tsx"
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx"

const look = { layout: "Properties", dense: true } as const

/** A button that opens settings and keeps them open while they are changed. Put `Field` and `Section` in it, as in `Properties`. */
export function Settings({
  label,
  icon = SlidersHorizontal,
  children,
}: {
  label: string
  icon?: Icon
  children?: ReactNode
}) {
  const { layout } = useBias()
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button icon={icon} variant={layout ? undefined : "outline"}>
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={8} aria-label={label} className="w-80 gap-3 px-1 py-2.5">
        <Bias value={look}>{children}</Bias>
      </PopoverContent>
    </Popover>
  )
}
