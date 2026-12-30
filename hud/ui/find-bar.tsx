// The bar that finds words in a text. It lies over a corner of it, so nothing moves when it opens.
import { useEffect, useRef } from "react"
import { CaseSensitive, ChevronDown, ChevronUp, X } from "lucide-react"
import { Button } from "./button.tsx"

export function FindBar({
  words,
  exact,
  at,
  count,
  onWords,
  onExact,
  onStep,
  onClose,
}: {
  words: string
  exact: boolean
  /** The hit that is shown, from 0. */
  at: number
  count: number
  onWords: (words: string) => void
  onExact: (exact: boolean) => void
  onStep: (by: 1 | -1) => void
  onClose: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current!.select(), [])
  return (
    <div
      role="search"
      className="absolute top-1.5 right-4 z-10 flex h-9 max-w-[calc(100%-2rem)] items-center gap-0.5 rounded-full border bg-popover pr-1 pl-3.5 font-sans shadow-popover [&_button]:size-7"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose()
        else if (e.key === "Enter" && e.target === input.current) onStep(e.shiftKey ? -1 : 1)
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <input
        ref={input}
        aria-label="Find in the file"
        placeholder="Find"
        autoComplete="off"
        spellCheck={false}
        value={words}
        onChange={(e) => onWords(e.target.value)}
        className="h-full w-40 min-w-16 shrink bg-transparent text-base outline-none placeholder:text-subtle-foreground pointer-coarse:text-[16px]"
      />
      <span role="status" className="w-20 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        {words && (count ? `${(at + 1).toLocaleString()} of ${count.toLocaleString()}` : "None")}
      </span>
      <Button variant="ghost" size="icon" hint="Match case" pressed={exact} onClick={() => onExact(!exact)}>
        <CaseSensitive />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        hint="Previous"
        shortcut="shift+enter"
        disabled={!count}
        onClick={() => onStep(-1)}
      >
        <ChevronUp />
      </Button>
      <Button variant="ghost" size="icon" hint="Next" shortcut="enter" disabled={!count} onClick={() => onStep(1)}>
        <ChevronDown />
      </Button>
      <Button variant="ghost" size="icon" hint="Close" shortcut="escape" onClick={onClose}>
        <X />
      </Button>
    </div>
  )
}
