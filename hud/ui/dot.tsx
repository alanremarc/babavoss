// A dot that says how things stand, with its meaning in words.
import { cn } from "./cn.ts"

export interface DotMark {
  /** `busy` turns, for something that is being made. */
  tone: "success" | "warning" | "danger" | "muted" | "busy"
  /** What it means. A tooltip shows it. */
  label: string
}
export const dotTones: Record<DotMark["tone"], string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  muted: "bg-subtle-foreground",
  busy: "size-2 animate-spin border border-muted-foreground border-t-transparent",
}
export function Dot({ tone, label, className }: DotMark & { className?: string }) {
  return (
    <span title={label} className={cn("inline-block size-1.5 shrink-0 rounded-full", dotTones[tone], className)}>
      <span className="sr-only">{label}</span>
    </span>
  )
}
