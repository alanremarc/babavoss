// One-line text field primitive

import * as React from "react"
import { flatField, useBias } from "./bias.ts"
import { cn } from "./cn.ts"

/** One line of text. */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  const { layout } = useBias()
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-7 w-full min-w-0 rounded-full border border-input bg-card px-3 py-0.5 text-base text-foreground transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm/relaxed file:font-medium file:text-foreground placeholder:text-subtle-foreground hover:border-foreground/35 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 md:text-sm/relaxed dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        layout === "Properties" && flatField,
        className
      )}
      {...props}
    />
  )
}

export { Input }
