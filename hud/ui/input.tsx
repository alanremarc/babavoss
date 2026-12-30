// One-line text field primitive

import * as React from "react"
import { flatField, useBias, wrongField } from "./bias.ts"
import { cn } from "./cn.ts"

/** One line of text. */
function Input({ className, type, placeholder, ...props }: React.ComponentProps<"input">) {
  const { layout, error, errorId } = useBias()
  return (
    <input
      type={type}
      data-slot="input"
      aria-invalid={!!error || undefined}
      aria-describedby={error && errorId}
      placeholder={error || placeholder}
      className={cn(
        "h-7 w-full min-w-0 rounded-full border border-input bg-card px-3 py-0.5 text-base text-foreground transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm/relaxed file:font-medium file:text-foreground placeholder:text-subtle-foreground hover:border-foreground/35 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm/relaxed",
        layout === "Properties" && flatField,
        wrongField,
        className
      )}
      {...props}
    />
  )
}

export { Input }
