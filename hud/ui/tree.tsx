// Nested things that open in place: files, chapters, a plan.
import { useEffect, useId, useMemo, useRef, useState } from "react"
import type { KeyboardEvent, ReactNode } from "react"
import { nestPaths } from "../core/file-tree.ts"
import type { PathNode } from "../core/file-tree.ts"
import { useBias } from "./bias.ts"
import { cn } from "./cn.ts"
import { Dot } from "./dot.tsx"
import type { DotMark } from "./dot.tsx"
import { fileIcon, folderIcon } from "./file-icon.tsx"
import { FoldMark, caret } from "./fold-icon.tsx"
import type { FoldIcon } from "./fold-icon.tsx"
import { foldsOf, keepFolds } from "./folds.ts"
import { Heading } from "./heading.tsx"
import { RowsMenu, askMenu, asksMenu } from "./menu.tsx"
import type { Icon, MenuAction } from "./menu.tsx"
import { bring, inSight } from "./scroll-fade.ts"
import { finding } from "./find.ts"
import { useSelection } from "./selection-menu.tsx"
import { besideRun } from "./run-names.ts"
import { besideName, nameFirst } from "./surface.ts"
import { useWindow } from "./window.ts"

export interface TreeItem {
  id: string
  title: string
  /** For a thing that opens, a `FoldIcon` says whether it is open. Without an icon it shows a caret that turns. */
  icon?: Icon | FoldIcon
  /** The fact at the end of the row, such as a count or a `Status`. */
  value?: ReactNode
  /** A dot that says how things stand with it. */
  mark?: DotMark
  /** Told on hover, such as the last thing that was said about it. */
  hint?: string
  /** Steps back, such as a hidden file or a finished ticket. */
  quiet?: boolean
  /** What it holds. Give an empty list for a folder whose content is not read yet. */
  items?: readonly TreeItem[]
  /** Whether it is open until the person folds it. By default the `open` of the tree says it. */
  open?: boolean
  /** Said inside an open folder that shows nothing, such as "Reading…" or why it could not be read. */
  note?: string
  /** A folder that is a place too: a click selects and opens it, and its icon only folds. */
  place?: boolean
}

/** The items of a `Tree` out of paths. `more` adds to the row of a file, such as its `value`. */
export function fileTree<T extends { path: string }>(
  files: readonly T[],
  more?: (file: T) => Partial<TreeItem>
): TreeItem[] {
  const item = ({ id, title, file, items }: PathNode<T>): TreeItem =>
    items
      ? { id, title, icon: folderIcon, items: items.map(item) }
      : { id, title, icon: fileIcon(title), ...more?.(file!) }
  return nestPaths(files, (file) => file.path).map(item)
}

const folded = new EventTarget()
/** Closes every folder of a tree, such as from a button above it. */
export function foldTree(id: string) {
  folded.dispatchEvent(new Event(id))
}
/** Opens folders of a tree, given from the outside in, and brings the last one into view once it is read. */
export function openTree(id: string, folders: readonly string[]) {
  folded.dispatchEvent(new CustomEvent(id, { detail: folders }))
}
type Line = { item: TreeItem; depth: number; open: boolean; above?: string; note?: string }

/** Shows nested things and opens them in place. It draws only what is in view, so it takes thousands. */
export function Tree({
  id,
  label,
  title,
  items,
  selected: chosen,
  onSelect,
  onOpen,
  open: opened = 0,
  menu,
  empty,
}: {
  /** Names the tree, so that it stays unfolded as it was. */
  id: string
  label: string
  /** Stands over it, as over `Rows`. */
  title?: string
  items: readonly TreeItem[]
  selected?: string
  /** Called for a thing that holds nothing, and for a folder that is a `place`. */
  onSelect: (id: string, item: TreeItem) => void
  /** Called when a folder opens, and for one that is open from the start without content. Read its content here. */
  onOpen?: (id: string) => void
  /** How many levels are open at first. `true` opens all. */
  open?: number | true
  menu?: (id: string) => readonly MenuAction[]
  empty?: string
}) {
  // An empty field of the address is nothing chosen.
  const selected = chosen || undefined
  const [folds, setFolds] = useState(() => foldsOf(id))
  const [active, setActive] = useState(selected)
  const list = useRef<HTMLDivElement>(null)
  const typed = useRef({ text: "", at: 0 })
  const name = useId()
  const coarse = matchMedia("(pointer: coarse)").matches
  const { layout } = useBias()
  const height = coarse ? 40 : layout === "Outline" ? 26 : 28

  const lines = useMemo(() => {
    const flat: Line[] = []
    const way = selected === undefined ? [] : wayTo(items, selected)
    function add(items: readonly TreeItem[], depth: number, above?: string) {
      for (const item of items) {
        const open =
          !!item.items &&
          (folds.get(item.id) ?? (way.includes(item.id) || (item.open ?? (opened === true || depth < opened))))
        flat.push({ item, depth, open, above })
        if (!open) continue
        add(item.items!, depth + 1, item.id)
        if (!item.items!.length && item.note)
          flat.push({
            item: { id: item.id + "\0", title: item.note },
            depth: depth + 1,
            open: false,
            above: item.id,
            note: item.note,
          })
      }
    }
    add(items, 0)
    return flat
  }, [items, folds, opened, selected])
  const found = useMemo(() => (selected === undefined ? undefined : itemOf(items, selected)), [items, selected])
  useSelection(found, menu)
  const [from, to] = useWindow(list, lines.length, height)

  function fold(ids: readonly string[], open: boolean) {
    const next = new Map(folds)
    for (const key of ids) next.set(key, open)
    keepFolds(id, next)
    setFolds(next)
    if (!open) return
    for (const key of ids) {
      asked.current.add(key)
      onOpen?.(key)
    }
  }
  // A folder can also be open because it was when the person left, or because the chosen thing is in it.
  const asked = useRef(new Set<string>())
  useEffect(() => {
    for (const { item, open } of lines) {
      if (!open || item.items!.length || asked.current.has(item.id)) continue
      asked.current.add(item.id)
      onOpen?.(item.id)
    }
  }, [lines])
  function reveal(index: number) {
    // A search can leave no rows, and then there is no list.
    const pane = list.current?.closest<HTMLElement>(".pane")
    if (!pane || index < 0) return
    const top = list.current!.getBoundingClientRect().top + index * height
    bring(pane, top, top + height)
  }
  const seen = useRef<string>(undefined)
  // A thing that was chosen elsewhere comes into view, with the folders around it open.
  useEffect(() => {
    if (selected === undefined) return
    setActive(selected)
    const closed = wayTo(items, selected).filter((key) => folds.get(key) === false)
    if (closed.length) fold(closed, true)
    // What a find leaves is read from its start.
    else if (selected !== seen.current || !finding(list.current)) reveal(lines.findIndex((l) => l.item.id === selected))
    seen.current = selected
  }, [selected, items.length])

  function go(index: number) {
    const line = lines[Math.min(Math.max(index, 0), lines.length - 1)]
    if (!line) return
    setActive(line.item.id)
    reveal(lines.indexOf(line))
  }
  const sought = useRef<string>(undefined)
  useEffect(() => {
    const at = lines.findIndex((l) => l.item.id === sought.current)
    if (at < 0) return
    sought.current = undefined
    setActive(lines[at]!.item.id)
    reveal(at)
  }, [lines])
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof CustomEvent) {
        const folders = e.detail as readonly string[]
        sought.current = folders.at(-1)
        fold(folders, true)
        return
      }
      const all = new Map<string, boolean>()
      const add = (items: readonly TreeItem[]) =>
        items.forEach((item) => item.items && (all.set(item.id, false), add(item.items)))
      add(items)
      keepFolds(id, all)
      setFolds(all)
    }
    folded.addEventListener(id, close)
    return () => folded.removeEventListener(id, close)
  }, [id, items, folds])
  function choose({ item, open, note }: Line, onIcon = false) {
    if (note) return
    setActive(item.id)
    if (item.place && !onIcon) {
      if (!open) fold([item.id], true)
      onSelect(item.id, item)
    } else if (item.items) fold([item.id], !open)
    else onSelect(item.id, item)
  }
  function press(e: KeyboardEvent) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
    const at = lines.findIndex((l) => l.item.id === active)
    const line = lines[at]
    const pane = list.current!.closest(".pane")
    const sight = pane ? inSight(pane) : { top: 0, bottom: 400 }
    // One row stays in sight from page to page.
    const page = Math.max(1, Math.floor((sight.bottom - sight.top) / height) - 1)
    const steps: Record<string, number> = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      Home: 0,
      End: lines.length - 1,
      PageDown: at + page,
      PageUp: at - page,
    }
    if (e.key in steps) go(steps[e.key]!)
    else if (e.key === "ArrowRight" && line?.item.items) line.open ? go(at + 1) : fold([line.item.id], true)
    else if (e.key === "ArrowLeft" && line)
      line.open ? fold([line.item.id], false) : go(lines.findIndex((l) => l.item.id === line.above))
    else if ((e.key === "Enter" || e.key === " ") && line) choose(line)
    else if (e.key === "*" && line)
      fold(
        lines.filter((l) => l.above === line.above && l.item.items).map((l) => l.item.id),
        true
      )
    else if (asksMenu(e) && line) askMenu(document.getElementById(name + line.item.id) ?? list.current!)
    else if (e.key.length === 1) {
      const text = Date.now() - typed.current.at < 700 ? typed.current.text + e.key : e.key
      typed.current = { text, at: Date.now() }
      const start = text.length > 1 ? at : at + 1
      const order = [...lines.slice(start), ...lines.slice(0, start)]
      const found = order.find((l) => l.item.title.toLowerCase().startsWith(text.toLowerCase()))
      if (found) go(lines.indexOf(found))
    } else return
    e.preventDefault()
  }

  const titled = (shown: ReactNode) =>
    title ? (
      <section className="min-w-0">
        <Heading title={title} className="px-2.5 pb-1" />
        {shown}
      </section>
    ) : (
      shown
    )
  if (!items.length)
    return empty ? titled(<p className="px-2.5 py-1.5 text-base text-muted-foreground">{empty}</p>) : null
  const rows = (
    <div
      ref={list}
      role="tree"
      aria-label={label}
      tabIndex={0}
      aria-activedescendant={active === undefined ? undefined : name + active}
      // A press gives it the focus too, and the rows must stay under the pointer then.
      onFocus={(e) => active === undefined && e.currentTarget.matches(":focus-visible") && go(0)}
      onKeyDown={press}
      className="group/tree relative min-w-0 outline-none select-none"
      style={{ height: lines.length * height }}
    >
      {lines.slice(from, to).map((line, i) => {
        const { item, depth, open } = line
        const icon = item.icon ?? (item.items && caret)
        return (
          <div
            key={item.id}
            id={name + item.id}
            role="treeitem"
            aria-level={depth + 1}
            aria-expanded={item.items && open}
            aria-selected={item.id === selected}
            data-object={item.id}
            title={besideRun(item.title, item.hint)}
            onClick={() => choose(line)}
            className={cn(
              "absolute inset-x-0 flex cursor-pointer items-center gap-1.5 rounded-lg pr-2.5 text-base not-aria-selected:data-over:bg-muted hover:bg-muted aria-selected:bg-accent aria-selected:font-medium",
              (item.quiet || line.note) && "text-muted-foreground",
              line.note && "cursor-default hover:bg-transparent",
              item.id === active &&
                "group-focus-visible/tree:outline-2 group-focus-visible/tree:outline-offset-[-2px] group-focus-visible/tree:outline-selection"
            )}
            style={{ top: (from + i) * height, height, paddingLeft: 6 + depth * 14 }}
          >
            <span
              aria-hidden
              data-slot="tree-icon"
              onClick={
                item.items &&
                ((e) => {
                  e.stopPropagation()
                  choose(line, true)
                })
              }
              // It is pressed in the whole height of the row, and the icon in it moves without moving that place.
              className="relative grid h-full w-3.5 shrink-0 place-items-center text-muted-foreground before:absolute before:-inset-x-1.5 before:inset-y-0"
            >
              {icon && <FoldMark icon={icon} open={open} />}
            </span>
            <span className={besideName}>
              <span className={cn(nameFirst, item.value === undefined && "in-data-over:pr-5")}>{item.title}</span>
              {item.mark && <Dot {...item.mark} />}
              {item.value !== undefined && (
                <span className="in-data-over:invisible shrink-0 text-xs leading-5 font-normal text-muted-foreground tabular-nums">
                  {item.value}
                </span>
              )}
            </span>
          </div>
        )
      })}
    </div>
  )
  if (!menu) return titled(rows)
  return titled(<RowsMenu menu={menu}>{rows}</RowsMenu>)
}

function itemOf(items: readonly TreeItem[], id: string): TreeItem | undefined {
  for (const item of items) {
    const found = item.id === id ? item : item.items && itemOf(item.items, id)
    if (found) return found
  }
}

/** The folders around one thing, from the outside in. */
function wayTo(items: readonly TreeItem[], id: string): string[] {
  for (const item of items) {
    if (item.id === id) return []
    if (!item.items) continue
    if (item.items.some((inner) => inner.id === id)) return [item.id]
    const way = wayTo(item.items, id)
    if (way.length) return [item.id, ...way]
  }
  return []
}
