// Home, the launcher: places at the side, the sessions and programs of one beside them, and one field that searches all of it. It lies over what is in view

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { ReactNode } from "react"
import { CheckIcon, CopyIcon, FolderIcon, Loader2Icon, SearchIcon, Trash2Icon, XIcon } from "lucide-react"
import { isTouchFirst } from "../adapters/page.ts"
import { timeAgo } from "../core/format.ts"
import { isModifiedClick } from "../core/keys.ts"
import {
  buildLauncher,
  closedAt,
  isSelectable,
  selectableRows,
  sessionsAt,
  stepRow,
  typedPath,
} from "../core/launcher.ts"
import type { LauncherRow } from "../core/launcher.ts"
import { ANYWHERE } from "../core/places.ts"
import type { Place } from "../core/places.ts"
import { formatRoute } from "../core/routes.ts"
import { titleOf, troubleOf } from "../core/sessions.ts"
import { Button } from "../ui/button.tsx"
import { cn } from "../ui/cn.ts"
import { useHud } from "./context.ts"
import { Launcher, PlaceMark, PlaceName, SessionName, UnseenDot } from "./marks.tsx"
import { useNow } from "./use-now.ts"
import { useSessionSearch } from "./use-session-search.ts"

const FIRST_PROMPT = "Use the skill-writer skill to build me a small program for "

const FIELD = '[data-slot="home-field"]'

/** Gives the keys to home, and tells whether it is in view. */
export function focusHome(): boolean {
  const field = document.querySelector<HTMLInputElement>(FIELD)
  field?.focus({ preventScroll: true })

  return field !== null
}

/** The key deletes text first. */
const hasTextAfter = (field: HTMLInputElement | null): boolean =>
  field !== null && (field.selectionStart !== field.selectionEnd || field.selectionEnd !== field.value.length)

const rowId = (key: string): string => `home-${key}`

function RowButton({
  label,
  children,
  className,
  onClick,
}: {
  readonly label: string
  readonly className?: string
  readonly children: ReactNode
  readonly onClick: () => void
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      title={label}
      onClick={(event) => {
        // The row around it is a link.
        event.preventDefault()
        event.stopPropagation()
        onClick()
      }}
      className={cn(
        "grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground opacity-0 group-hover/row:opacity-100 group-aria-selected/row:opacity-100 hover:bg-accent hover:text-foreground pointer-coarse:size-9 pointer-coarse:opacity-100 [&_svg]:size-3.5",
        className
      )}
    >
      {children}
    </button>
  )
}

function Row({
  row,
  now,
  isElsewhere,
  isSelected,
  isBusy,
  onSelect,
  onRun,
}: {
  readonly row: LauncherRow
  readonly now: number
  /** The list has rows of several places, so each says its own. */
  readonly isElsewhere: boolean
  readonly isSelected: boolean
  readonly isBusy: boolean
  readonly onSelect: () => void
  readonly onRun: () => void
}) {
  const { actions, data, unseen } = useHud()
  const isDisabled = !isSelectable(row)
  const where = isElsewhere && row.kind !== "place" && (
    <PlaceName place={row.place} className="max-w-[45%] shrink-0 text-muted-foreground" />
  )

  const face = () => {
    switch (row.kind) {
      case "session": {
        const { session } = row
        const trouble = troubleOf(session, data.skillsIn.get(session.workdir ?? ""))

        return (
          <>
            <SessionName session={session} />
            {where}
            {trouble && <span className="shrink-0 text-destructive">{trouble}</span>}
            {unseen.has(session.sessionId) && <UnseenDot />}
            <span className="flex-1" />
            <span className="flex shrink-0 items-center">
              {!session.closed && (
                <RowButton label={`Close ${titleOf(session)}`} onClick={() => void actions.close(session)}>
                  <XIcon />
                </RowButton>
              )}
              {/* A phone has room for one: the other is in the session's menu. */}
              <RowButton
                label={`Delete ${titleOf(session)}`}
                onClick={() => void actions.remove(session)}
                className={cn("hover:text-destructive", !session.closed && "max-sm:hidden")}
              >
                <Trash2Icon />
              </RowButton>
            </span>
            <span className="w-24 shrink-0 truncate text-right text-muted-foreground max-sm:w-16">{session.skill}</span>
            <span className="min-w-9 shrink-0 text-right text-xs text-subtle-foreground tabular-nums">
              {timeAgo(session.updatedAt, now)}
            </span>
          </>
        )
      }
      case "start":
        return (
          <>
            <Launcher
              skill={row.skill.name}
              className="max-w-40 group-aria-selected/row:border-input group-aria-selected/row:text-foreground"
            />
            {where}
            <span className="min-w-0 flex-1 truncate text-subtle-foreground">
              {row.skill.broken ?? row.skill.description}
            </span>
            {row.skill.broken && <span className="shrink-0 text-destructive">Program broken</span>}
          </>
        )
      case "place":
        return (
          <>
            <PlaceMark place={row.place} />
            <PlaceName place={row.place} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate text-subtle-foreground">{row.place.displayPath}</span>
          </>
        )
    }
  }

  const props = {
    id: rowId(row.key),
    role: "option",
    tabIndex: -1,
    "aria-selected": isSelected,
    "aria-disabled": isDisabled || undefined,
    "aria-busy": isBusy || undefined,
    "data-slot": "home-row",
    "data-kind": row.kind,
    // Only a pointer that moves selects, so that a list scrolled by the keys keeps its selection.
    onPointerMove: () => {
      if (!isDisabled && !isSelected) onSelect()
    },
    className: cn(
      "group/row flex h-8.5 scroll-my-1.5 items-center gap-2 rounded-md px-2 outline-none pointer-coarse:h-11",
      isDisabled ? "opacity-60" : "cursor-pointer",
      // Without a keyboard no row is the next one.
      isSelected && "bg-accent pointer-coarse:bg-transparent"
    ),
  }
  const content = (
    <>
      {isBusy && <Loader2Icon aria-hidden className="size-4 shrink-0 animate-spin text-muted-foreground" />}
      {face()}
    </>
  )

  // A link, so that the browser can open a session in another tab.
  return row.kind === "session" ? (
    <a
      {...props}
      href={formatRoute({ kind: "session", name: row.session.name })}
      title={row.session.error}
      draggable={false}
      onClick={(event) => {
        if (isModifiedClick(event)) return
        event.preventDefault()
        onRun()
      }}
    >
      {content}
    </a>
  ) : (
    <div {...props} onClick={() => !isDisabled && onRun()}>
      {content}
    </div>
  )
}

function Rail({
  shown,
  place,
  onPlace,
  onMore,
  folded,
}: {
  readonly shown: readonly Place[]
  readonly place: Place | undefined
  readonly onPlace: (place: Place) => void
  readonly onMore: () => void
  readonly folded: number
}) {
  const { data, unseen } = useHud()
  const ref = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    ref.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [place?.key])

  return (
    <nav
      ref={ref}
      aria-label="Places"
      className="flex w-48 shrink-0 flex-col overflow-y-auto pb-4 max-sm:w-auto max-sm:flex-row max-sm:overflow-x-auto max-sm:pb-0"
    >
      {shown.map((other) => {
        const sessions = sessionsAt(data.sessions ?? [], other)
        const isUnderRepo = other.isLinked && shown.some((main) => main.repo === other.repo && !main.isLinked)

        return (
          <button
            key={other.key}
            type="button"
            tabIndex={-1}
            aria-current={other.key === place?.key || undefined}
            title={other.displayPath}
            onClick={() => onPlace(other)}
            className={cn(
              "flex h-8.5 shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-muted-foreground hover:text-foreground aria-[current=true]:bg-accent aria-[current=true]:text-foreground pointer-coarse:h-10",
              isUnderRepo && "sm:pl-5"
            )}
          >
            <PlaceMark place={other} />
            <span className="min-w-0 flex-1 truncate">{isUnderRepo ? other.branch : other.name}</span>
            {sessions.some((session) => unseen.has(session.sessionId)) && <UnseenDot />}
            {sessions.length > 0 && (
              <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">{sessions.length}</span>
            )}
          </button>
        )
      })}
      {folded > 0 && (
        <button
          type="button"
          tabIndex={-1}
          onClick={onMore}
          className="flex h-8.5 shrink-0 cursor-pointer items-center rounded-md px-2 text-left text-subtle-foreground hover:text-foreground pointer-coarse:h-10"
        >
          {folded} more
        </button>
      )}
    </nav>
  )
}

function Hint({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <kbd className="font-sans text-muted-foreground">{name}</kbd>
      {children}
    </span>
  )
}

function FirstRun() {
  const { attempt } = useHud()
  const [isCopied, setIsCopied] = useState(false)

  return (
    <section data-slot="first-run" className="mx-auto flex max-w-md flex-col items-start gap-3 py-12">
      <h2 className="text-lg font-semibold">No programs yet</h2>
      <p className="text-base text-muted-foreground">
        Your coding agent builds them. Tell it what you want to see and steer, and the program appears here.
      </p>
      <code className="w-full rounded-lg bg-well px-3 py-2.5 font-mono text-sm select-all">{FIRST_PROMPT}…</code>
      <Button onClick={() => void attempt(() => navigator.clipboard.writeText(FIRST_PROMPT)).then(setIsCopied)}>
        {isCopied ? <CheckIcon /> : <CopyIcon />} {isCopied ? "Copied" : "Copy for your agent"}
      </Button>
    </section>
  )
}

export interface HomeProps {
  /** The session in view. */
  readonly currentId: string | undefined
  readonly firstPlace: string | undefined
  /** Also list the places without sessions. */
  readonly isUnfolded: boolean
  /** The person moved to another place. */
  readonly onPlace: (key: string) => void
  /** Null where nothing is under it. */
  readonly onClose: (() => void) | null
}

export function Home({ currentId, firstPlace, isUnfolded, onPlace, onClose }: HomeProps) {
  const { actions, attempt, client, data, places, recent, unseen } = useHud()
  const { keepWorkdir, lookUpSkills, sessions, skillsIn } = data
  const now = useNow()
  const [placeKey, setPlaceKey] = useState<string>()
  const [showsAll, setShowsAll] = useState(isUnfolded)
  const [showsClosed, setShowsClosed] = useState(false)
  const [query, setQuery] = useState("")
  /** Null until the person moves, so that the launcher can propose a row. */
  const [pickedKey, setPickedKey] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const followsKeys = useRef(false)
  const search = useSessionSearch(client, query)

  const place = places.find((other) => other.key === (placeKey ?? firstPlace)) ?? places.find((other) => other.isListed)
  const shown = useMemo(
    () => places.filter((other) => showsAll || other.isListed || other.key === place?.key),
    [place?.key, places, showsAll]
  )
  const path = typedPath(query, places)

  // The programs of every place in the rail are known before the person gets there.
  useEffect(() => lookUpSkills(shown.map((other) => other.key)), [lookUpSkills, shown])

  const { groups, selectedKey: proposedKey } = useMemo(
    () =>
      buildLauncher({
        places,
        sessions: sessions ?? [],
        skillsIn,
        place,
        currentId,
        recent,
        query,
        showsClosed,
        matches: search.matches,
      }),
    [currentId, place, places, query, recent, search.matches, sessions, showsClosed, skillsIn]
  )
  const foldedClosed = place && !query && !showsClosed ? closedAt(sessions ?? [], place).length : 0
  const rows = selectableRows(groups)
  const selectedKey = rows.some((row) => row.key === pickedKey) ? pickedKey : proposedKey
  const selected = rows.find((row) => row.key === selectedKey)

  useLayoutEffect(() => {
    if (!followsKeys.current) return
    followsKeys.current = false
    if (selectedKey === rows[0]?.key) listRef.current?.scrollTo({ top: 0 })
    else listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [rows, selectedKey])

  // The line that unfolds them stands at the end, where the list may be cut.
  useLayoutEffect(() => {
    if (showsClosed) listRef.current?.querySelector('[data-group="closed"]')?.scrollIntoView({ block: "nearest" })
  }, [showsClosed])

  const type = (text: string) => {
    setQuery(text)
    setPickedKey(null)
    listRef.current?.scrollTo({ top: 0 })
  }

  const moveTo = (key: string) => {
    setPlaceKey(key)
    if (key !== ANYWHERE) onPlace(key)
    type("")
  }

  const start = async (skill: string, at: Place, key: string) => {
    if (busyKey) return
    setBusyKey(key)
    await actions.start(skill, at)
    setBusyKey(null)
  }

  const run = (row: LauncherRow) => {
    if (row.kind === "place") return moveTo(row.place.key)
    if (row.kind === "start") return void start(row.skill.name, row.place, row.key)
    if (row.session.sessionId === currentId && onClose) onClose()
    else actions.open(row.session)
  }

  const another = (row: LauncherRow) => {
    if (row.kind === "session" && !row.place.isMissing) void start(row.session.skill, row.place, row.key)
  }

  const openPath = async (dir: string) => {
    let isKnown = false
    const isAnswered = await attempt(async () => {
      isKnown = await keepWorkdir(dir)
      if (!isKnown) throw new Error(`There is no folder at ${dir}`)
    })
    if (isAnswered && isKnown) moveTo(dir)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing) return
    const isSideways = event.key === "ArrowLeft" || event.key === "ArrowRight"
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      followsKeys.current = true
      setPickedKey(stepRow(rows, selectedKey, event.key === "ArrowDown" ? 1 : -1))
    } else if (isSideways && !query && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      const at = shown.findIndex((other) => other.key === place?.key)
      const next = shown[(at + (event.key === "ArrowRight" ? 1 : -1) + shown.length) % shown.length]
      if (next) moveTo(next.key)
    } else if (event.key === "Enter") {
      event.preventDefault()
      if (event.repeat) return
      if (path) void openPath(path)
      else if (selected)
        (event.ctrlKey || event.metaKey) && selected.kind === "session" ? another(selected) : run(selected)
    } else if (
      event.key === "Delete" &&
      !event.repeat &&
      selected?.kind === "session" &&
      !hasTextAfter(inputRef.current)
    ) {
      event.preventDefault()
      if (event.shiftKey) void actions.remove(selected.session)
      else if (!selected.session.closed) void actions.close(selected.session)
    } else if (event.key === "Escape" && !event.repeat) {
      event.preventDefault()
      if (query) type("")
      else onClose?.()
    }
  }

  // The field has the keys as soon as home is in view, and gets them back when a button that had them is gone.
  useLayoutEffect(() => {
    if (!isTouchFirst()) inputRef.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (event.target !== inputRef.current && event.target !== document.body) return
      inputRef.current?.focus({ preventScroll: true })
      onKeyDown(event)
    }
    window.addEventListener("keydown", listen)

    return () => window.removeEventListener("keydown", listen)
  })

  // Until the first answer nobody knows whether there are programs, and a page that says "none" must not flash.
  const isFirstRun =
    sessions?.length === 0 && skillsIn.size > 0 && ![...skillsIn.values()].some((skills) => skills.length > 0)

  const status =
    sessions === null ||
    isFirstRun ||
    rows.length > 0 ||
    path ||
    search.isSearching ||
    (place && !skillsIn.has(place.key))
      ? ""
      : query
        ? "Nothing matches"
        : place?.isMissing
          ? "This folder is gone."
          : "No programs here yet. Ask your agent to build one."

  return (
    <section
      aria-label="Home"
      data-slot="home"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.()
        // A click beside the field leaves the keys in it. Text that can be copied is selected as usual.
        if (event.button === 0 && !(event.target as HTMLElement).closest("input, code")) event.preventDefault()
      }}
      className={cn("h-full", onClose && "absolute inset-0 z-20 bg-background/85 backdrop-blur-xs")}
    >
      <div className="mx-auto flex h-full w-full max-w-4xl flex-col px-4 pt-6 max-sm:px-2 max-sm:pt-2">
        <h1 className="sr-only">Home</h1>
        <div className="flex h-10 shrink-0 items-center gap-2.5 rounded-lg border border-border bg-card px-3 focus-within:border-input pointer-coarse:h-11">
          <SearchIcon aria-hidden className="size-3.5 shrink-0 text-subtle-foreground" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Find a place, program, or session"
            aria-expanded
            aria-autocomplete="list"
            aria-controls="home-list"
            aria-activedescendant={selected ? rowId(selected.key) : undefined}
            data-slot="home-field"
            placeholder="Find a place, program, or session"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => type(event.target.value)}
            className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle-foreground pointer-coarse:text-[1rem]"
          />
        </div>

        <div className="flex min-h-0 flex-1 gap-4 pt-3 max-sm:flex-col max-sm:gap-2 max-sm:pt-2">
          {places.some((other) => other.key !== ANYWHERE) && (
            // It stays while searching, so that nothing moves under the eye. Then the list is of no single place.
            <Rail
              shown={shown}
              place={query ? undefined : place}
              folded={places.length - shown.length}
              onPlace={(other) => moveTo(other.key)}
              onMore={() => setShowsAll(true)}
            />
          )}
          <div
            ref={listRef}
            id="home-list"
            role="listbox"
            aria-label="Sessions and programs"
            className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain pb-4"
          >
            {path && (
              <div
                role="option"
                aria-selected
                onClick={() => void openPath(path)}
                className="flex h-8.5 cursor-pointer items-center gap-2 rounded-md bg-accent px-2 pointer-coarse:h-11"
              >
                <FolderIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">Work in {path}</span>
              </div>
            )}
            {groups.map((group) => (
              <div
                key={group.id}
                role="group"
                aria-label={group.label || "Sessions"}
                data-group={group.id}
                className="not-first:pt-3"
              >
                {group.label && (
                  <div aria-hidden className="px-2 py-1 text-xs text-subtle-foreground">
                    {group.label}
                  </div>
                )}
                {group.rows.map((row) => (
                  <Row
                    key={row.key}
                    row={row}
                    now={now}
                    isElsewhere={query !== "" || group.id === "back"}
                    isSelected={!path && row.key === selectedKey}
                    isBusy={row.key === busyKey}
                    onSelect={() => setPickedKey(row.key)}
                    onRun={() => run(row)}
                  />
                ))}
              </div>
            ))}
            {foldedClosed > 0 && (
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowsClosed(true)}
                className="mt-3 flex h-8.5 cursor-pointer items-center rounded-md px-2 text-subtle-foreground hover:text-foreground pointer-coarse:h-11"
              >
                {foldedClosed} closed
              </button>
            )}
            {isFirstRun && !query && <FirstRun />}
            <p role="status" className={cn("px-2 py-1.5 text-muted-foreground", !status && "sr-only")}>
              {status || (unseen.size > 0 ? `${unseen.size} new` : "")}
            </p>
          </div>
        </div>

        <footer className="flex h-8 shrink-0 items-center gap-4 border-t border-border-subtle px-2 text-xs text-subtle-foreground pointer-coarse:hidden">
          {(path || selected) && (
            <Hint name="↵">
              {path || selected?.kind === "place" ? "Go there" : selected?.kind === "start" ? "Start" : "Open"}
            </Hint>
          )}
          {!query && shown.length > 1 && <Hint name="← →">Place</Hint>}
          {selected?.kind === "session" && <Hint name="Ctrl ↵">Another</Hint>}
          {selected?.kind === "session" && !selected.session.closed && <Hint name="Del">Close</Hint>}
          {selected?.kind === "session" && <Hint name="⇧ Del">Delete</Hint>}
          {(query || onClose) && <Hint name="Esc">{query ? "Clear" : "Back"}</Hint>}
        </footer>
      </div>
    </section>
  )
}
