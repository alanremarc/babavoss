// A labelled control and longer text input
import { useId } from "react"
import type { ComponentProps, ReactNode } from "react"
import { Bias, flatField, useBias, wrongField } from "./bias.ts"
import { cn } from "./cn.ts"

/** Names the one control inside it. Among `Properties` the name stands before it. */
export function Field({
  label,
  error,
  action,
  children,
}: {
  label: string
  /** What is wrong with the value, such as "Needs text". It stands in an empty control, and under one that says something. */
  error?: string | false
  /** A small button at the end of the line, such as one that shows the value in the work. */
  action?: ReactNode
  children: ReactNode
}) {
  const bias = useBias()
  const { layout } = bias
  const errorId = useId()
  const line = (
    <label
      onClick={(e) => {
        // The first of several choices would take a click on the name for its own.
        if (
          (e.target as Element).matches("[data-slot=field-name]") &&
          e.currentTarget.querySelector("[data-slot=segmented]")
        )
          e.preventDefault()
      }}
      className={
        layout === "Properties"
          ? "group/field grid min-h-7 grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-x-2 text-sm/5 has-[textarea]:items-baseline"
          : "group/field grid gap-1.5 text-sm"
      }
    >
      <span data-slot="field-name" className="text-muted-foreground">
        {label}
      </span>
      <Bias value={{ ...bias, field: true, error: error || undefined, errorId }}>{children}</Bias>
      {error && (
        <span
          id={errorId}
          // It describes the control and is no part of its name.
          aria-hidden
          className={cn(
            "text-xs text-warning [overflow-wrap:anywhere] group-has-[[aria-invalid]:placeholder-shown]/field:sr-only",
            layout === "Properties" && "col-start-2 pb-1"
          )}
        >
          {error}
        </span>
      )}
    </label>
  )
  if (!action) return line
  // Beside the label, because a click on a label goes to its control.
  return (
    <div
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] gap-x-1 [&_[data-size=icon]]:size-7 [&_[data-size=icon]_svg]:size-3.5",
        layout === "Properties" ? "items-start" : "items-end"
      )}
    >
      {line}
      <Bias value={{ layout: "Bar" }}>{action}</Bias>
    </div>
  )
}

/** Several lines of text. Beside the work it is as high as its text, and plain until it is used. */
export function Textarea({ className, placeholder, ...props }: ComponentProps<"textarea">) {
  const { layout, error, errorId } = useBias()
  return (
    <textarea
      data-slot="textarea"
      aria-invalid={!!error || undefined}
      aria-describedby={error && errorId}
      placeholder={error || placeholder}
      className={cn(
        "min-h-20 w-full min-w-0 resize-y rounded-2xl border border-input bg-card px-3 py-2 text-base leading-relaxed text-foreground transition-colors outline-none placeholder:text-subtle-foreground hover:border-foreground/35 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50 pointer-coarse:text-[16px]",
        (layout === "Properties" || layout === "Transcript") &&
          cn(flatField, "field-sizing-content min-h-7 resize-none py-1 text-sm/5"),
        wrongField,
        className
      )}
      {...props}
    />
  )
}
