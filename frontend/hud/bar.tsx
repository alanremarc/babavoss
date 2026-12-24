// The bar: one small mark at the bottom left, the pill of the baba in view, which opens the palette and shows what needs the person

import { SearchIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { babaHint } from "../core/babas.ts"
import { BabaAvatar } from "../parts/baba-face.tsx"
import { RING } from "../parts/ring.ts"
import { Menu, type MenuOf } from "./menu.tsx"

/** What needs the person, the most pressing first. The bar has room for one dot, and its words name them all. */
export interface BarSignals {
  /** A host call waits for an answer. */
  readonly waiting: boolean
  /** The baba in view waits for a firmware that can run it. */
  readonly stopped: boolean
  /** Another baba that points at the same folder changed out of view. */
  readonly unread: boolean
}

function dotOf({ waiting, stopped, unread }: BarSignals): string | null {
  return waiting ? "bg-destructive animate-pulse motion-reduce:animate-none" : stopped ? "bg-warning" : unread ? "bg-primary" : null
}

export function Bar({
  baba,
  signals,
  menu,
  onOpen,
}: {
  /** The baba in view. A page has none, and the bar is a plain way into the palette there. */
  readonly baba: ApiBabaSummary | undefined
  readonly signals: BarSignals
  readonly menu: MenuOf | null
  readonly onOpen: () => void
}) {
  const dot = dotOf(signals)
  const words = [
    baba ? babaHint(baba) : "",
    signals.waiting ? "A call waits for you" : "",
    signals.stopped ? "It waits for its firmware" : "",
    signals.unread ? "Another baba changed" : "",
    "Switch: Ctrl K or ⌘ K",
  ].filter(Boolean)

  const button = (
    <button
      type="button"
      data-slot="bar"
      aria-label={words.join(". ").replaceAll("\n", ". ")}
      aria-haspopup="dialog"
      title={words.join("\n")}
      onClick={onOpen}
      className={cn(
        "relative flex h-7 cursor-pointer items-center rounded-full border border-border bg-popover text-muted-foreground shadow-popover transition-colors hover:border-foreground/30 hover:text-foreground",
        baba ? "px-[3px]" : "w-7 justify-center",
        RING,
      )}
    >
      {baba ? <BabaAvatar baba={baba} className="h-5" /> : <SearchIcon aria-hidden className="size-3.5" />}
      {dot && <span aria-hidden data-slot="bar-dot" className={cn("absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2 ring-popover", dot)} />}
    </button>
  )

  return menu ? (
    <Menu side="top" menu={menu} className="flex self-start">
      {button}
    </Menu>
  ) : (
    <div className="flex self-start">{button}</div>
  )
}
