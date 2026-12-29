// A labelled control and longer text input
import type { ComponentProps, ReactNode } from "react"
import { cn } from "./cn.ts"

/** Names the one control inside it. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

/** Several lines of text. */
export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "min-h-20 w-full min-w-0 resize-y rounded-2xl border border-input bg-card px-3 py-2 text-base leading-relaxed text-foreground transition-colors outline-none placeholder:text-subtle-foreground hover:border-foreground/35 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50 pointer-coarse:text-[16px]",
        className
      )}
      {...props}
    />
  )
}
