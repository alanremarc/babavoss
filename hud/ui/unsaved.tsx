// The bar over the end of a slot while something in it is not saved.
import { useRef } from "react"
import type { MouseEvent } from "react"
import { Save, Undo2 } from "lucide-react"
import { useDeclared } from "./actions.ts"
import { Bias } from "./bias.ts"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { Refused, useWork, working } from "./confirm.tsx"
import { useKeys } from "./keys.ts"
import { Key } from "./key.tsx"
import { notify } from "./notices.tsx"
import { surface } from "./surface.ts"

export interface UnsavedOf {
  /** How many changes wait. At 0 there is no bar. */
  count: number
  /** Ctrl+Enter and Ctrl+S save too. */
  save: () => unknown
  /** Drops them at once. Return what brings them back, and the person can undo it. */
  discard: () => (() => void) | void
  /** Why they cannot be saved now, such as "Task needs text". A click on Save then goes to the first wrong field. */
  blocked?: string | false
  /** What the button says. "Save" by default, "Replace" when somebody else changed the same meanwhile. */
  action?: string
}

export function Unsaved({ count, save, discard, blocked, action = "Save" }: UnsavedOf) {
  const work = useWork()
  const bar = useRef<HTMLDivElement>(null)
  const changes = count === 1 ? "1 change" : count + " changes"
  function start() {
    if (!blocked) return void work.start(save)
    const slot = bar.current?.closest("[data-layout]")
    slot?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus()
  }
  const key = count > 0 && start
  useKeys({ "mod+enter": key, "mod+s": key })
  function drop() {
    const undo = discard()
    if (undo) notify({ text: changes + " discarded", undo })
  }
  useDeclared(
    count
      ? [
          { label: `${action} ${changes}`, icon: Save, shortcut: "mod+enter", disabled: blocked || false, run: start },
          { label: `Discard ${changes}`, icon: Undo2, run: drop },
        ]
      : []
  )
  if (!count) return null
  return (
    <div data-slot="unsaved" className="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex justify-center">
      <div
        ref={bar}
        role="group"
        aria-label={changes + " not saved"}
        // The caret stays where the person types.
        onMouseDown={(e: MouseEvent) => e.preventDefault()}
        className={cn(surface, "pointer-events-auto flex w-full max-w-96 items-center gap-1 py-1.5 pr-1.5 pl-3.5")}
      >
        <span role="status" className="min-w-0 flex-1 truncate">
          {changes}
        </span>
        <Bias value={{}}>
          <Button size="sm" variant="ghost" onClick={drop}>
            Discard
          </Button>
          <Refused work={work}>
            <span className="inline-flex" onClick={blocked ? start : undefined}>
              <Button
                size="sm"
                disabled={blocked || false}
                aria-busy={work.busy || undefined}
                className={cn(working, "gap-1.5 px-2.5")}
                onClick={start}
              >
                {action}
                <Key of="mod+enter" className="font-sans text-2xs opacity-60" />
              </Button>
            </span>
          </Refused>
        </Bias>
      </div>
    </div>
  )
}
