// The menu of the selected item, offered in the bar over the part that holds the item.
import { createContext, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import { DropdownMenu } from "radix-ui"
import { Items, MenuButton } from "./menu.tsx"
import type { MenuAction } from "./menu.tsx"

interface Selection {
  readonly title: string
  /** Asks for the actions as they are now. */
  readonly actions: () => readonly MenuAction[]
}
function selections() {
  let all: readonly Selection[] = []
  const heard = new Set<() => void>()
  const set = (next: readonly Selection[]) => {
    all = next
    heard.forEach((tell) => tell())
  }
  return {
    add(one: Selection) {
      set([...all, one])
      return () => set(all.filter((other) => other !== one))
    },
    hear(tell: () => void) {
      heard.add(tell)
      return () => void heard.delete(tell)
    },
    /** Where several parts hold a selected item, the one that was selected last counts. */
    last: () => all.at(-1),
  }
}
const Scope = createContext<ReturnType<typeof selections> | undefined>(undefined)

/** Connects the parts inside it, such as a `Tree`, with the `SelectionMenu` beside them. */
export function SelectionScope({ children }: { children: ReactNode }) {
  const [scope] = useState(selections)
  return <Scope value={scope}>{children}</Scope>
}

/** Tells the scope around a part which of its items is selected. Without an item or actions it tells nothing. */
export function useSelection(
  item: { id: string; title: string } | undefined,
  menu: ((id: string) => readonly MenuAction[]) | undefined
) {
  const scope = useContext(Scope)
  const { id, title } = item ?? {}
  const offered = !!scope && id !== undefined && !!menu?.(id).length
  // A baba makes its menu anew with each render. Only another item or another name is news to the button.
  const latest = useRef(menu)
  useLayoutEffect(() => {
    latest.current = menu
  })
  useLayoutEffect(() => {
    if (offered) return scope.add({ title: title!, actions: () => latest.current?.(id) ?? [] })
  }, [scope, offered, id, title])
}

/** Three dots with the menu of the selected item around it. It shows nothing while there is none. */
export function SelectionMenu() {
  const scope = useContext(Scope)
  const selection = useSyncExternalStore(scope?.hear ?? nothing, () => scope?.last())
  return (
    selection && (
      <MenuButton label="Selected item actions">
        <Asked {...selection} />
      </MenuButton>
    )
  )
}
const nothing = () => () => {}

/** What an open menu acts on stays the same, also when something else is selected meanwhile. */
function Asked(selection: Selection) {
  const [{ title, actions }] = useState(() => ({ title: selection.title, actions: selection.actions() }))
  return (
    <>
      <DropdownMenu.Label className="max-w-64 truncate px-2.5 pt-1 pb-0.5 text-xs text-muted-foreground">
        {title}
      </DropdownMenu.Label>
      <Items actions={actions} led />
    </>
  )
}
