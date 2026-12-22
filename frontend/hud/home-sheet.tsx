// The sheet of one home: its babas awake and asleep, the skills that start a new one, and the home's own actions

import { useEffect, useRef, useState } from "react"
import { ChevronDownIcon, SearchIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { filterBabas, isAwake, listBabas } from "../babas.ts"
import { useStudio } from "../context.tsx"
import { HIGHLIGHT, isStepKey, stepOption } from "../list-row.ts"
import { RING } from "../skills/parts.tsx"
import { BabaRow } from "./baba-row.tsx"
import { newBabaKey, NewBabaOptions, OtherSkills } from "./new-baba.tsx"
import { Head, HomeMark, HomeName, Label, MARK, SHEET_ROW, Tool, TwiceButton } from "./parts.tsx"

/** With more babas than this, the sheet gets a field to find one. */
const FIELD_FROM = 12
/** A longer list of sleeping babas is cut here. */
const ASLEEP_SHOWN = 5
const MORE = "more-babas"

const QUIET = cn("cursor-pointer rounded-[4px] text-muted-foreground transition-colors hover:text-foreground", RING)

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)

    return () => clearInterval(timer)
  }, [everyMs])

  return now
}

export function HomeSheet({
  inViewId,
  onPick,
  onActions,
}: {
  /** The baba this tab shows now, under the sheet. */
  readonly inViewId: string | null
  readonly onPick: (baba: ApiBabaSummary) => void
  /** Opens the sheet of one baba. */
  readonly onActions: (babaId: string) => void
}) {
  const { api, babas, home, navigate, notify, openingIds, skillEntries } = useStudio()
  const now = useNow(30_000)
  const [query, setQuery] = useState("")
  const [whole, setWhole] = useState(false)
  /** Null until the person moves, so the sheet can propose the first option. */
  const [picked, setPicked] = useState<string | null>(null)
  const fieldRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  const all = listBabas(babas, openingIds)
  const searchable = all.length > FIELD_FROM
  const words = searchable ? query.trim() : ""
  const found = filterBabas(all, words)
  const running = found.filter((baba) => isAwake(baba) || baba.runsElsewhere || openingIds.has(baba.babaId))
  const resting = found.filter((baba) => !running.includes(baba))
  // One hidden row would only be replaced by the row that offers it.
  const asleep = whole || words || resting.length <= ASLEEP_SHOWN + 1 ? resting : resting.slice(0, ASLEEP_SHOWN)
  const hidden = resting.length - asleep.length
  const opening = skillEntries.filter((entry) => entry.opensBabas)
  const starts = words ? opening.filter((entry) => entry.skill.toLowerCase().includes(words.toLowerCase())) : opening
  const others = skillEntries.filter((entry) => !entry.opensBabas && (entry.promptware || entry.hasBlueprint))

  const keys = [
    ...running.map((b) => b.babaId),
    ...asleep.map((b) => b.babaId),
    ...(hidden > 0 ? [MORE] : []),
    ...starts.map((s) => newBabaKey(s.skill)),
  ]
  const highlight = picked && keys.includes(picked) ? picked : (keys[0] ?? null)

  // Opened over a baba, the focus is still in its frame, where this sheet would not hear the keys.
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
    const selected = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (e.key === "ArrowRight" && !(inField && query) && selected?.querySelector("[data-actions]")) {
      e.preventDefault()
      selected.querySelector<HTMLElement>("[data-actions]")?.click()
    } else if (isStepKey(e.key)) {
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
      selected?.querySelector<HTMLElement>("[data-run]")?.click()
    } else if (e.key === "Escape" && query) {
      // With nothing typed, Escape is left to the HUD, which closes the sheet.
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
    // Heard on the way down, so the sheet has its say before the HUD that holds it.
    const listener = (e: KeyboardEvent) => onKeyRef.current(e)
    window.addEventListener("keydown", listener, true)

    return () => window.removeEventListener("keydown", listener, true)
  }, [])

  const showMore = () => {
    setPicked(resting[ASLEEP_SHOWN]?.babaId ?? null)
    setWhole(true)
  }

  const remove = async () => {
    try {
      await api(`/__api/homes/${encodeURIComponent(home.slug)}`, { method: "DELETE" })
      location.assign("/")
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err))
    }
  }

  const rows = (list: readonly ApiBabaSummary[]) =>
    list.map((baba) => (
      <BabaRow
        key={baba.babaId}
        baba={baba}
        highlighted={highlight === baba.babaId}
        inView={baba.babaId === inViewId}
        now={now}
        onPick={onPick}
        onActions={onActions}
      />
    ))

  return (
    <>
      <Head
        mark={<HomeMark place={home} />}
        tools={
          <>
            <Tool action="audit" onClick={() => navigate("/audit")}>
              Audit
            </Tool>
            <Tool action="settings" onClick={() => navigate("/settings")}>
              Settings
            </Tool>
          </>
        }
      >
        <span className="flex min-w-0 items-baseline gap-2 font-semibold">
          <HomeName place={home} />
        </span>
      </Head>

      {searchable && (
        <div className="flex h-9 shrink-0 items-center gap-2.5 border-t border-border-subtle pr-3 pl-2.5">
          <span aria-hidden className={cn(MARK, "text-muted-foreground")}>
            <SearchIcon className="size-3.5" />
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
              className={cn(QUIET, "px-1 text-meta")}
            >
              Clear
            </button>
          ) : (
            <span className="text-meta text-subtle-foreground tabular-nums">{all.length}</span>
          )}
        </div>
      )}

      <div data-slot="home-sheet" className="min-h-0 overflow-y-auto px-1.5 pb-2">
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
          className="flex flex-col outline-none"
        >
          {running.length > 0 && (
            <div role="group" aria-label="Running" className="flex flex-col">
              <Label>Running</Label>
              {rows(running)}
            </div>
          )}
          {resting.length > 0 && (
            <div role="group" aria-label="Asleep" className="flex flex-col">
              <Label>Asleep</Label>
              {rows(asleep)}
              {hidden > 0 && (
                <div
                  id={`option-${MORE}`}
                  role="option"
                  aria-selected={highlight === MORE}
                  data-option={MORE}
                  className={cn("flex rounded-[7px]", highlight === MORE && HIGHLIGHT)}
                >
                  <button type="button" tabIndex={-1} data-run="" onClick={showMore} className={cn(SHEET_ROW, "text-muted-foreground")}>
                    <span aria-hidden className="grid h-5 w-10 shrink-0 place-items-center">
                      <ChevronDownIcon className="size-3.5" />
                    </span>
                    {hidden} more
                  </button>
                </div>
              )}
            </div>
          )}
          {words && found.length === 0 && (
            <p role="status" className="flex h-8 items-center px-2 text-body text-muted-foreground">
              No baba matches
            </p>
          )}

          {starts.length > 0 && (
            <div role="group" aria-label="New baba" className="flex flex-col">
              <Label>New baba</Label>
              <NewBabaOptions entries={starts} described={all.length === 0} highlight={highlight} />
            </div>
          )}
        </div>

        {opening.length === 0 && (
          <p className="px-2 pt-2 text-body text-muted-foreground">
            {others.length > 0
              ? "No skill here has a blueprint yet, so there is nothing to open."
              : "This home has no skills. Add one as skills/<name>/SKILL.md and it appears here."}
          </p>
        )}
        {!words && <OtherSkills entries={others} />}
      </div>

      <p data-slot="home-own" className="flex h-7 shrink-0 items-center gap-3 border-t border-border-subtle px-3 text-meta text-subtle-foreground">
        <span className="min-w-0 flex-1 truncate" title={home.path}>
          {home.exists ? (home.displayPath ?? home.path) : "This folder is missing"}
        </span>
        <button
          type="button"
          data-action="copy-path"
          onClick={() => {
            void navigator.clipboard?.writeText(home.path)
            notify(`Copied ${home.path}`)
          }}
          className={QUIET}
        >
          Copy path
        </button>
        <TwiceButton action="remove-home" sure="Remove from the list?" onRun={() => void remove()} className={QUIET}>
          Remove home
        </TwiceButton>
      </p>
    </>
  )
}
