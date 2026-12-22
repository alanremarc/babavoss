// The page of one home: calls waiting for the person, its babas by newest change, and the skills that open a new one

import { useEffect, useRef, useState } from "react"
import { ChevronDownIcon, SearchIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import { BabaRow } from "./baba-row.tsx"
import { filterBabas, listBabas } from "./babas.ts"
import { useStudio } from "./context.tsx"
import { HeldCalls } from "./held-calls.tsx"
import { HIGHLIGHT, isStepKey, ROW, ROW_ICON, stepOption } from "./list-row.ts"
import { newBabaKey, NewBabaOptions, OtherSkills } from "./new-baba.tsx"
import { Heading } from "./section.tsx"

/** A longer list is cut here, and gets a field to search all of it. */
const SHOWN = 12
const MORE = "more-babas"

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)

    return () => clearInterval(timer)
  }, [everyMs])

  return now
}

export function HomePage() {
  const { babas, heldCalls, openingIds, skillEntries } = useStudio()
  const now = useNow(30_000)
  const [query, setQuery] = useState("")
  const [whole, setWhole] = useState(false)
  /** Null until the person moves, so the page can propose the first option. */
  const [picked, setPicked] = useState<string | null>(null)
  const fieldRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  const all = listBabas(babas, openingIds)
  const searchable = all.length > SHOWN
  const words = searchable ? query.trim() : ""
  const found = filterBabas(all, words)
  // One hidden row would only be replaced by the row that offers it.
  const shown = whole || words || found.length <= SHOWN + 1 ? found : found.slice(0, SHOWN)
  const hidden = found.length - shown.length
  const opening = skillEntries.filter((entry) => entry.opensBabas)
  const starts = words ? opening.filter((entry) => entry.skill.toLowerCase().includes(words.toLowerCase())) : opening
  const others = skillEntries.filter((entry) => !entry.opensBabas && (entry.promptware || entry.hasBlueprint))

  const keys = [...shown.map((b) => b.babaId), ...(hidden > 0 ? [MORE] : []), ...starts.map((s) => newBabaKey(s.skill))]
  const highlight = picked && keys.includes(picked) ? picked : keys[0] ?? null

  // Coming here from a baba leaves the focus in its frame, where this page would not hear the keys.
  useEffect(() => {
    ;(fieldRef.current ?? listRef.current)?.focus({ preventScroll: true })
  }, [])

  const type = (text: string) => {
    setQuery(text)
    setPicked(null)
  }

  const onKey = (e: KeyboardEvent) => {
    const target = e.target instanceof HTMLElement ? e.target : null
    const inField = target === fieldRef.current && target !== null
    const elsewhere =
      !inField && target?.closest("button, a, input, textarea, select, [contenteditable]") && target !== listRef.current
    if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[role="menu"], [role="dialog"]')) {
      return
    }
    if (isStepKey(e.key)) {
      if (inField && query && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        return
      }
      const options = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-option]") ?? [])]
      const spots = options.map((el) => {
        const { left, top } = el.getBoundingClientRect()

        return { x: left, y: top }
      })
      const current = options.findIndex((el) => el.dataset.option === highlight)
      const next = options[stepOption(spots, current, e.key)]
      if (next) {
        e.preventDefault()
        setPicked(next.dataset.option ?? null)
        next.scrollIntoView({ block: "nearest" })
      }
    } else if (elsewhere) {
      return
    } else if (e.key === "Enter") {
      e.preventDefault()
      listRef.current?.querySelector<HTMLElement>('[aria-selected="true"] [data-run]')?.click()
    } else if (e.key === "Escape" && query) {
      e.preventDefault()
      type("")
    } else if (!inField && fieldRef.current && e.key.length === 1 && e.key !== " ") {
      // The key itself is typed into the field that now has the focus.
      fieldRef.current.focus()
    }
  }
  const onKeyRef = useRef(onKey)
  onKeyRef.current = onKey
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyRef.current(e)
    window.addEventListener("keydown", listener)

    return () => window.removeEventListener("keydown", listener)
  }, [])

  const showMore = () => {
    setPicked(found[SHOWN]?.babaId ?? null)
    setWhole(true)
  }

  return (
    <div data-slot="home-page" className="stable-gutter min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pt-5">
        <HeldCalls calls={heldCalls} />

        <div
          ref={listRef}
          role="listbox"
          tabIndex={0}
          aria-label="Babas and skills"
          aria-activedescendant={highlight ? `option-${highlight}` : undefined}
          onPointerMove={(e) => {
            const option = (e.target as HTMLElement).closest<HTMLElement>("[data-option]")?.dataset.option
            if (option && option !== highlight) {
              setPicked(option)
            }
          }}
          className="flex flex-col gap-5 outline-none"
        >
          {all.length > 0 && (
            <div role="group" aria-label="Babas" className="flex flex-col">
              {searchable ? (
                <div className="mb-1 flex h-8 items-center gap-2.5 border-b border-border-subtle px-2">
                  <span aria-hidden className={ROW_ICON}>
                    <SearchIcon />
                  </span>
                  <input
                    ref={fieldRef}
                    type="text"
                    aria-label="Find a baba"
                    data-slot="baba-search"
                    placeholder="Find a baba"
                    autoComplete="off"
                    spellCheck={false}
                    value={query}
                    onChange={(e) => type(e.target.value)}
                    className="h-full min-w-0 flex-1 bg-transparent text-body text-foreground outline-none placeholder:text-subtle-foreground"
                  />
                  {query ? (
                    <button
                      type="button"
                      onClick={() => {
                        type("")
                        fieldRef.current?.focus()
                      }}
                      className="cursor-pointer rounded-[4px] px-1 text-meta text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Clear
                    </button>
                  ) : (
                    <span className="text-meta text-subtle-foreground tabular-nums">{all.length}</span>
                  )}
                </div>
              ) : (
                <Heading title="Babas" count={all.length} />
              )}
              {shown.map((baba) => (
                <BabaRow key={baba.babaId} baba={baba} highlighted={highlight === baba.babaId} now={now} />
              ))}
              {hidden > 0 && (
                <div
                  id={`option-${MORE}`}
                  role="option"
                  aria-selected={highlight === MORE}
                  data-option={MORE}
                  className={cn("flex rounded-[5px]", highlight === MORE && HIGHLIGHT)}
                >
                  <button type="button" tabIndex={-1} data-run="" onClick={showMore} className={cn(ROW, "text-muted-foreground")}>
                    <span aria-hidden className={ROW_ICON}>
                      <ChevronDownIcon />
                    </span>
                    {hidden} more
                  </button>
                </div>
              )}
              {words && shown.length === 0 && (
                <p role="status" className="flex h-7 items-center px-2 text-body text-muted-foreground">
                  No baba matches
                </p>
              )}
            </div>
          )}

          {starts.length > 0 && (
            <div role="group" aria-label="New baba" className="flex flex-col">
              <Heading title="New baba" />
              <NewBabaOptions entries={starts} described={all.length === 0} highlight={highlight} />
            </div>
          )}
        </div>

        {opening.length === 0 && (
          <p className="px-2 text-body text-muted-foreground">
            {others.length > 0
              ? "No skill here has a blueprint yet, so there is nothing to open."
              : "This home has no skills. Add one as skills/<name>/SKILL.md and it appears here."}
          </p>
        )}
        {!words && <OtherSkills entries={others} />}
      </div>
    </div>
  )
}
