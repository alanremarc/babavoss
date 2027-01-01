// Picker primitive: one choice out of several, found by typing, and a new one where the baba can make it

import { useId, useLayoutEffect, useRef, useState } from "react"
import type { KeyboardEvent, RefObject } from "react"
import { CheckIcon, ChevronDownIcon, Plus } from "lucide-react"
import { findActions } from "../core/action-find.ts"
import { useBias } from "./bias.ts"
import { cn } from "./cn.ts"
import { perform } from "./perform.tsx"
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx"
import { bring } from "./scroll-fade.ts"
import { chosenMark, panelRow } from "./surface.ts"

interface Option<T extends string> {
  readonly value: T
  readonly label: string
  /** Stands before the label, for people and other things known by their look. */
  readonly picture?: string
  /** Any CSS color, as a dot before the label, where the thing has its own color elsewhere. */
  readonly color?: string
}
export interface SelectProps<T extends string> {
  label: string
  value: T
  options: readonly Option<T>[]
  onChange: (next: T) => void
  /**
   * Offers to create an option when none has what was typed. It gets the words without space around them, makes the
   * option and chooses it. When it returns the promise of a tool, a refusal is shown in the corner of the work.
   */
  onCreate?: (name: string) => unknown
  /** Without a surface until hovered, for a choice inside a line of text. */
  quiet?: boolean
  disabled?: boolean
  className?: string
}

/** One choice out of several, shown on demand and found by typing. */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  onCreate,
  quiet = false,
  disabled,
  className,
}: SelectProps<T>) {
  const { layout } = useBias()
  const [open, setOpen] = useState(false)
  /** What was typed on the closed button. */
  const [start, setStart] = useState("")
  const trigger = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  /** A finger opens no keyboard over the options until it asks for the field. */
  const touched = useRef(false)
  /** It stays on the side where it opened, also when fewer options would fit on the other one. */
  const [side, setSide] = useState<"top" | "bottom">("bottom")
  const chosen = options.find((option) => option.value === value)
  function turn(next: boolean, typed = "") {
    setStart(typed)
    if (next) setSide("bottom")
    setOpen(next)
  }
  function press(e: KeyboardEvent) {
    touched.current = false
    if (open || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
    const typed = e.key.length === 1 && e.key !== " "
    if (!typed && e.key !== "ArrowDown" && e.key !== "ArrowUp") return
    e.preventDefault()
    turn(true, typed ? e.key : "")
  }
  return (
    <Popover open={open && !disabled} onOpenChange={turn}>
      <PopoverTrigger
        ref={trigger}
        type="button"
        role="combobox"
        data-slot="select-trigger"
        aria-label={label}
        disabled={disabled}
        onPointerDown={(e) => (touched.current = e.pointerType !== "mouse")}
        onKeyDown={press}
        className={cn(
          "inline-flex h-7 w-fit max-w-full min-w-0 items-center gap-1.5 rounded-full border border-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50 pointer-coarse:h-10",
          quiet ? "-mx-2.5 text-muted-foreground hover:bg-muted" : "bg-muted hover:bg-accent",
          layout === "Head" && "rounded-lg bg-transparent px-1.5 font-semibold hover:bg-muted",
          layout === "Properties" && "-mx-2 rounded-lg bg-transparent px-2 text-sm text-foreground hover:bg-muted",
          className,
          // Open, it looks the same under the pointer and without it.
          "data-[state=open]:border-ring! data-[state=open]:bg-accent! data-[state=open]:text-foreground!"
        )}
      >
        <span className="truncate">{chosen && <Face option={chosen} />}</span>
        <ChevronDownIcon
          aria-hidden
          className={cn("size-3.5 shrink-0 text-subtle-foreground", open && "rotate-180 text-foreground")}
        />
      </PopoverTrigger>
      <PopoverContent
        data-slot="select-content"
        aria-label={label}
        side={side}
        align="start"
        collisionPadding={8}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          if (touched.current) return (e.currentTarget as HTMLElement).focus({ preventScroll: true })
          field.current?.focus({ preventScroll: true })
          field.current?.setSelectionRange(start.length, start.length)
        }}
        onInteractOutside={(e) => {
          // The name of a `Field` around it presses the button, which closes it.
          if (trigger.current?.closest("label")?.contains(e.target as Node)) e.preventDefault()
        }}
        // The field stays beside the button while the options get fewer.
        className="max-h-[min(24rem,var(--radix-popover-content-available-height))] w-max max-w-[min(24rem,var(--radix-popover-content-available-width))] min-w-[max(11rem,var(--radix-popover-trigger-width))] gap-0 p-1 data-[side=top]:flex-col-reverse"
      >
        <Choices
          label={label}
          value={value}
          options={options}
          start={start}
          field={field}
          onSide={setSide}
          onCreate={onCreate}
          onChoose={(next) => {
            turn(false)
            if (next !== value) onChange(next)
          }}
          onClose={() => turn(false)}
        />
      </PopoverContent>
    </Popover>
  )
}

/** An option as it looks in the list and on the button. */
function Face({ option: { picture, color, label } }: { option: Option<string> }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {picture ? (
        <img alt="" src={picture} className="size-4.5 shrink-0 rounded-full object-cover object-top" />
      ) : (
        color && <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color }} />
      )}
      <span className="truncate">{label}</span>
    </span>
  )
}

/** Without accents, which are seldom typed. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "")

function Choices<T extends string>({
  label,
  value,
  options,
  start,
  field,
  onSide,
  onCreate,
  onChoose,
  onClose,
}: Pick<SelectProps<T>, "label" | "value" | "options" | "onCreate"> & {
  start: string
  field: RefObject<HTMLInputElement | null>
  onSide: (side: "top" | "bottom") => void
  onChoose: (next: T) => void
  onClose: () => void
}) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState(start)
  const find = (query: string) =>
    findActions(
      options.map((option) => ({ name: plain(option.label), option })),
      plain(query)
    ).map(({ option }) => option)
  const found = find(query)
  const name = query.trim()
  const offer = !!onCreate && !!name && !found.length
  const count = offer ? 1 : found.length
  const first = (query: string) => (query.trim() ? 0 : options.findIndex((option) => option.value === value))
  /** The row that Enter takes. The offer is none before the person goes there. */
  const [walked, setAt] = useState(() => (find(start).length ? first(start) : -1))
  const at = Math.min(walked, count - 1)
  /** The keyboard brings its row into view. Under the pointer nothing moves. */
  const follow = useRef(true)

  function see() {
    const row = list.current!.querySelector("[data-highlighted]")?.getBoundingClientRect()
    if (row && follow.current) bring(list.current!, row.top, row.bottom)
  }
  useLayoutEffect(see, [at, query])
  useLayoutEffect(() => {
    const surface = box.current!.parentElement!
    // Fewer options make it lower, and not narrower.
    surface.style.minWidth = surface.offsetWidth + "px"
    // Its place, and with it its height, comes a moment later.
    const sizes = new ResizeObserver(() => {
      if (surface.dataset.side === "top") onSide("top")
      see()
    })
    sizes.observe(list.current!)
    return () => sizes.disconnect()
  }, [])

  function take(at: number) {
    const option = found[at]
    if (option) onChoose(option.value)
    else if (offer && at === 0) {
      onClose()
      void perform({ label: `Create “${name}”`, run: () => onCreate(name) })
    }
  }
  function press(e: KeyboardEvent) {
    // What stands around the button has keys of its own.
    e.stopPropagation()
    if (e.nativeEvent.isComposing) return
    follow.current = true
    if (e.key === "ArrowDown") setAt(count ? (at + 1) % count : -1)
    else if (e.key === "ArrowUp") setAt(at > 0 ? at - 1 : count - 1)
    else if (e.key === "Enter") at < 0 ? setAt(offer ? 0 : -1) : take(at)
    else if (e.key === "Tab") onClose()
    else return
    e.preventDefault()
  }
  const row = (i: number) => ({
    id: id + i,
    role: "option",
    "data-slot": "select-item",
    "data-highlighted": i === at ? "" : undefined,
    onPointerMove() {
      follow.current = false
      if (i !== at) setAt(i)
    },
    // The field keeps the focus.
    onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(),
    onClick: () => take(i),
    className: panelRow,
  })
  return (
    <div ref={box} className="contents" onKeyDown={press}>
      <input
        ref={field}
        role="combobox"
        aria-label={onCreate ? "Find or create" : "Find"}
        aria-expanded
        aria-autocomplete="list"
        aria-controls={id}
        aria-activedescendant={at < 0 ? undefined : id + at}
        autoComplete="off"
        spellCheck={false}
        placeholder={onCreate ? "Find or create" : "Find"}
        value={query}
        onChange={(e) => {
          const next = e.target.value
          follow.current = true
          setQuery(next)
          setAt(find(next).length ? first(next) : -1)
        }}
        className="h-8 w-full shrink-0 bg-transparent px-2.5 outline-none placeholder:text-muted-foreground pointer-coarse:h-10 pointer-coarse:text-[16px]"
      />
      <p role="status" className="shrink-0 px-2.5 py-1.5 text-muted-foreground empty:hidden">
        {found.length ? "" : "Nothing found"}
      </p>
      <div
        ref={list}
        id={id}
        role="listbox"
        aria-label={label}
        className="scroll-fade min-h-0 overflow-y-auto overscroll-contain rounded-[0.875rem]"
      >
        {found.map((option, i) => (
          <div key={option.value} {...row(i)} aria-selected={option.value === value}>
            <span className="min-w-0 flex-1">
              <Face option={option} />
            </span>
            {option.value === value && <CheckIcon className={chosenMark} />}
          </div>
        ))}
        {offer && (
          <div {...row(0)} aria-selected={false}>
            <Plus className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{`Create “${name}”`}</span>
          </div>
        )}
      </div>
    </div>
  )
}
