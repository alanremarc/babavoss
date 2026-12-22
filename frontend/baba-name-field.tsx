// The name of a baba while the person edits it in place: Enter or leaving the field keeps it, Escape does not

import { useEffect, useRef } from "react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../sdk/contracts/index.ts"
import { babaName, unnamedLabel } from "./babas.ts"
import { useStudio } from "./context.tsx"

export function BabaNameField({
  baba,
  className,
  onDone,
}: {
  readonly baba: ApiBabaSummary
  readonly className?: string
  readonly onDone: () => void
}) {
  const { renameBaba } = useStudio()
  const ref = useRef<HTMLInputElement | null>(null)
  const over = useRef(false)

  // The menu that asked for the field still holds the focus in this frame.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.select()
    })

    return () => cancelAnimationFrame(frame)
  }, [])

  const finish = (keep: boolean) => {
    if (over.current) {
      return
    }
    over.current = true
    const value = ref.current?.value.trim() ?? ""
    // The program's title shown as the start of the edit is not a name until it is changed.
    if (keep && (baba.name || value !== unnamedLabel(baba))) {
      void renameBaba(baba.babaId, value)
    }
    onDone()
  }

  return (
    <input
      ref={ref}
      type="text"
      aria-label="Name"
      data-slot="baba-name-field"
      defaultValue={babaName(baba)}
      placeholder={unnamedLabel(baba)}
      autoComplete="off"
      spellCheck={false}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) {
          return
        }
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault()
          finish(e.key === "Enter")
        }
      }}
      className={cn(
        "min-w-0 rounded-[4px] bg-background text-foreground ring-1 ring-ring outline-none placeholder:text-subtle-foreground",
        className,
      )}
    />
  )
}
