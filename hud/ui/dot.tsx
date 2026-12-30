// A dot that says how things stand, with its meaning in words.
import { cn } from "./cn.ts"

export interface DotMark {
  tone: "success" | "warning" | "danger" | "muted"
  /** What it means. A tooltip shows it. */
  label: string
}
export const dotTones: Record<DotMark["tone"], string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  muted: "bg-subtle-foreground",
}
export function Dot({ tone, label, className }: DotMark & { className?: string }) {
  return (
    <span title={label} className={cn("inline-block size-1.5 shrink-0 rounded-full", dotTones[tone], className)}>
      <span className="sr-only">{label}</span>
    </span>
  )
}
