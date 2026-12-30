// The search over everything that can be done on the page.
import { useId, useRef, useState } from "react"
import type { KeyboardEvent } from "react"
import { Check } from "lucide-react"
import { Dialog } from "radix-ui"
import { findActions } from "../core/action-find.ts"
import { presses } from "../core/presses.ts"
import { declaredActions } from "./actions.ts"
import type { DeclaredAction } from "./actions.ts"
import { cn } from "./cn.ts"
import { Key } from "./key.tsx"
import { useKeys } from "./keys.ts"
import type { MenuAction } from "./menu.tsx"
import { perform } from "./perform.tsx"
import { chosenMark, lastRow, panelRow, surface } from "./surface.ts"

const OPEN = "mod+shift+p"

/** One stands in every page. */
export function ActionSearch() {
  const [all, setAll] = useState<readonly DeclaredAction[]>()
  const chosen = useRef<MenuAction>(undefined)
  const from = useRef<Element>(null)
  const showing = useRef(false)
  showing.current = !!all
  useKeys({
    [OPEN]() {
      from.current = document.activeElement
      setAll(declaredActions())
    },
  })
  return (
    <Dialog.Root open={!!all} onOpenChange={(open) => !open && setAll(undefined)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80]" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(
            surface,
            "fixed top-[12dvh] left-1/2 z-[80] flex max-h-[min(26rem,70dvh)] w-[min(28rem,calc(100vw-1rem))] -translate-x-1/2 flex-col p-1 outline-none"
          )}
          // The focus is back where it was before the action moves it on.
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            // It can already be open again.
            if (!showing.current && from.current instanceof HTMLElement) from.current.focus({ preventScroll: true })
            const action = chosen.current
            chosen.current = undefined
            if (action) setTimeout(() => void perform(action))
          }}
        >
          <Dialog.Title className="sr-only">Actions</Dialog.Title>
          {all && (
            <Found
              all={all}
              onChoose={(action) => {
                chosen.current = action
                setAll(undefined)
              }}
              onClose={() => setAll(undefined)}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Found({
  all,
  onChoose,
  onClose,
}: {
  all: readonly DeclaredAction[]
  onChoose: (action: MenuAction) => void
  onClose: () => void
}) {
  const id = useId()
  const [query, setQuery] = useState("")
  const [at, setAt] = useState(0)
  const found = findActions(all, query)
  const lead = all.some(({ action }) => action.icon)
  function press(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step && found.length) setAt((at + step + found.length) % found.length)
    else if (e.key === "Enter") choose(found[at])
    // Otherwise the browser prints.
    else if (presses(OPEN, e)) onClose()
    else return
    e.preventDefault()
  }
  function choose(one: DeclaredAction | undefined) {
    if (one && !one.action.disabled) onChoose(one.action)
  }
  return (
    <>
      <input
        role="combobox"
        aria-label="Find an action"
        aria-expanded
        aria-controls={id}
        aria-activedescendant={found[at] && id + at}
        autoComplete="off"
        spellCheck={false}
        placeholder="Find an action"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setAt(0)
        }}
        onKeyDown={press}
        className="h-8 shrink-0 bg-transparent px-2.5 outline-none placeholder:text-muted-foreground pointer-coarse:h-10 pointer-coarse:text-base"
      />
      <div id={id} role="listbox" aria-label="Actions" className="min-h-0 overflow-y-auto">
        {found.map(({ name, action }, i) => {
          const { icon: Icon, disabled, danger, shortcut, checked } = action
          return (
            <div
              key={name}
              id={id + i}
              ref={(row) => {
                if (i === at) row?.scrollIntoView({ block: "nearest" })
              }}
              role="option"
              aria-selected={i === at}
              aria-disabled={!!disabled}
              data-highlighted={i === at ? "" : undefined}
              data-disabled={disabled ? "" : undefined}
              onPointerMove={() => i !== at && setAt(i)}
              onClick={() => choose(found[i])}
              className={cn(
                panelRow,
                i === found.length - 1 && lastRow,
                danger && "text-destructive data-disabled:text-destructive/60"
              )}
            >
              {lead && (
                <span className={cn("grid size-3.5 shrink-0 place-items-center", !danger && "text-muted-foreground")}>
                  {Icon && <Icon className="size-3.5" />}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {disabled && typeof disabled === "string" ? (
                <span className="shrink-0 pl-4 text-xs">{disabled}</span>
              ) : (
                shortcut && <Key of={shortcut} className="shrink-0 pl-4 font-sans text-xs text-subtle-foreground" />
              )}
              {checked && <Check className={chosenMark} />}
            </div>
          )
        })}
      </div>
      {!found.length && <p className="px-2.5 py-1.5 text-muted-foreground">No action has this</p>}
    </>
  )
}
