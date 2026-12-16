// The small parts the verification page draws that the kit does not hold: a lamp for how a step or a run stands, a quiet
// age, and Markdown run inline for a title. Rows, pages, empties and Markdown blocks are the kit's.
import { useEffect, useState } from "react"
import { Check, Minus, X } from "lucide-react"
import { Content, cn } from "babavoss/ui"
import type { Result as Recorded, walked } from "../src/runs.ts"

export type Result = "" | Recorded
export type Walked = ReturnType<typeof walked>

/** A result as a word, for a title and a screen reader. */
export const WORD: Record<Result, string> = { pass: "passed", fail: "failed", skip: "skipped", "": "not walked" }
/** A run's standing as the result its lamp shows. */
export const LIT: Record<Walked, Result> = { passed: "pass", failed: "fail", open: "" }

/** How a step or a run stands, as a light: a tick once passed, a cross where it failed, a dash where skipped, an empty ring until then. */
export const Lamp = ({ result, size = "size-4", className }: { result: Result; size?: string; className?: string }) => (
  <span
    aria-hidden
    className={cn(
      "flex shrink-0 items-center justify-center rounded-full",
      size,
      result === "pass" && "bg-success text-background",
      result === "fail" && "bg-destructive text-background",
      result === "skip" && "bg-warning text-background",
      result === "" && "border-[1.5px] border-border bg-background",
      className,
    )}
  >
    {result === "pass" && <Check className="size-[70%]" strokeWidth={3} />}
    {result === "fail" && <X className="size-[70%]" strokeWidth={3} />}
    {result === "skip" && <Minus className="size-[70%]" strokeWidth={3} />}
  </span>
)

export const ago = (t: number, now: number) => {
  const s = Math.max(0, Math.round((now - t) / 1000))

  return !t ? "" : s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`
}

export function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms)

    return () => clearInterval(timer)
  }, [ms])

  return now
}

/** A title's own Markdown, one run: its code, emphasis and links. */
export const Inline = ({ text }: { text: string }) => <Content.Markdown inline text={text} />
