// A labelled control and longer text input
import type { ComponentProps, ReactNode } from "react"
import { Bias, flatField, useBias } from "./bias.ts"
import { cn } from "./cn.ts"

/** Names the one control inside it. Among `Properties` the name stands before it. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  const bias = useBias()
  const { layout } = bias
  return (
    <label
      className={
        layout === "Properties"
          ? "grid min-h-7 grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-x-2 text-sm/5 has-[textarea]:items-baseline"
          : "grid gap-1.5 text-sm"
      }
    >
      <span className="text-muted-foreground">{label}</span>
      <Bias value={{ ...bias, field: true }}>{children}</Bias>
    </label>
  )
}

/** Several lines of text. */
export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  const { layout } = useBias()
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "min-h-20 w-full min-w-0 resize-y rounded-2xl border border-input bg-card px-3 py-2 text-base leading-relaxed text-foreground transition-colors outline-none placeholder:text-subtle-foreground hover:border-foreground/35 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50 pointer-coarse:text-[16px]",
        layout === "Properties" && cn(flatField, "field-sizing-content min-h-7 resize-none py-1 text-sm/5"),
        className
      )}
      {...props}
    />
  )
}
