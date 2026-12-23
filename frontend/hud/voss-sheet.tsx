// The sheet of the voss: every home with the babas awake in it, and one field to find a home or add one

import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { PlusIcon, SearchIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary, ApiHomeSummary, StudioBootstrap } from "../../sdk/contracts/index.ts"
import { homePath, isPathQuery, placeRows } from "../core/homes.ts"
import { vossFacts } from "../core/voss-facts.ts"
import { VossMark } from "../parts/voss-face.tsx"
import type { VossApi } from "../voss/connection.ts"
import { useVoss } from "../voss/use-voss.ts"
import { useAddHome } from "./add-home.tsx"
import { HomeMenu } from "./home-menu.tsx"
import { type OwnHome, PlaceName, placeMark, type Row, SheetRow } from "./home-row.tsx"
import { Menu, MenuDots, type MenuOf } from "./menu.tsx"
import { Head, MARK } from "./sheet.tsx"
import { VossMenu } from "./voss-menu.tsx"

/** With more homes than this, the field to find one shows before anything is typed. */
const FIELD_FROM = 8

export function VossSheet({
  bootstrap,
  api,
  changed,
  own,
  lostConnection = false,
}: {
  readonly bootstrap: StudioBootstrap
  readonly api: VossApi
  /** Null inside a home, where the sheet listens to the voss itself; see `useVoss`. */
  readonly changed: number | null
  readonly own?: OwnHome
  readonly lostConnection?: boolean
}) {
  const { homes: listedHomes, awake } = useVoss(bootstrap, api, changed)
  // The tab's own home is known before the list arrives, and its babas are known best here.
  const homes = own && !listedHomes.some((home) => home.slug === own.home.slug) ? [own.home, ...listedHomes] : listedHomes
  const awakeIn = (home: ApiHomeSummary): readonly ApiBabaSummary[] =>
    own && home.slug === own.home.slug ? own.babas : (awake.get(home.slug) ?? [])
  const [query, setQuery] = useState("")
  const [addingAsked, setAddingAsked] = useState(false)
  /** Null until the person moves, so the sheet can propose a row of its own. */
  const [highlight, setHighlight] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const waitingKey = useRef<"run" | "enter" | null>(null)

  const browsing = isPathQuery(query)
  const adding = addingAsked || homes.length === 0

  // The field owns the keys of this sheet, shown or not.
  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  const type = (text: string) => {
    setQuery(text)
    setHighlight(null)
    setError(null)
    waitingKey.current = null
    inputRef.current?.focus()
  }

  const open = (home: ApiHomeSummary) => {
    if (own && home.slug === own.home.slug) {
      own.onOpen()
    } else {
      location.assign(homePath(home.slug))
    }
  }

  const adder = useAddHome({ api, homes, query, onType: type, onOpen: open, onProblem: setError })
  const { folder, stale, foundRows, byHand } = adder

  const homeRows = (): readonly Row[] =>
    placeRows(homes, query).map(({ place, nested }) => ({
      key: place.path,
      mark: placeMark(place, true),
      label: <PlaceName place={place} nested={nested} />,
      detail: place.exists ? (place.displayPath ?? place.path) : "This folder is missing",
      nested,
      home: place,
      awake: awakeIn(place),
      run: () => open(place),
    }))

  const addRow: Row = {
    key: "add",
    mark: <PlusIcon />,
    label: "Add home",
    note: adder.missing > 0 ? `${adder.missing} found` : undefined,
    detail: "Homes on this computer that are not in the list yet",
    quiet: true,
    run: () => {
      setAddingAsked(true)
      type("")
    },
  }
  const rows: readonly Row[] = browsing
    ? adder.folderRows()
    : adding
      ? [...foundRows(), ...byHand]
      : query.trim()
        ? [...homeRows(), ...foundRows("add"), adder.browseRow]
        : [...homeRows(), addRow]

  // An untouched list proposes the tab's own home, or the home used last. Anything typed proposes its first match.
  const lastUsed = homes.reduce<ApiHomeSummary | undefined>(
    (last, p) => (!last || p.lastSeenAt > last.lastSeenAt ? p : last),
    undefined,
  )
  const proposedPath = own?.home.path ?? lastUsed?.path
  const proposed = adding || query.trim() ? 0 : Math.max(0, rows.findIndex((row) => row.key === proposedPath))
  const highlighted = Math.min(highlight ?? proposed, Math.max(0, rows.length - 1))
  const current = rows[highlighted]

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [current?.key])

  // While a folder is read, the rows still belong to the one before, so the key waits for its own rows.
  const act = (kind: "run" | "enter") => {
    if (stale) {
      waitingKey.current = kind
    } else {
      current?.[kind]?.()
    }
  }
  useEffect(() => {
    const kind = waitingKey.current
    if (!stale && kind) {
      waitingKey.current = null
      act(kind)
    }
  }, [stale])

  const move = (step: number) => {
    if (rows.length > 0) {
      setHighlight((highlighted + step + rows.length) % rows.length)
    }
  }
  const back = () => {
    if (!query) {
      setAddingAsked(false)
    }
    type("")
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || adder.busyKey) {
      return
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      move(e.key === "ArrowDown" ? 1 : -1)
    } else if (e.key === "Enter") {
      e.preventDefault()
      act("run")
    } else if (e.key === "Tab" && !e.shiftKey && (stale || current?.enter)) {
      e.preventDefault()
      act("enter")
    } else if (e.key === "Escape" && (query || (addingAsked && homes.length > 0))) {
      // With nothing to step back from, Escape is left to whatever holds this sheet.
      e.preventDefault()
      back()
    }
  }

  const voss = vossFacts(bootstrap)
  // The pages of the voss are shown inside a home: this tab's own, or from the voss's own page the one used last.
  const goVoss = own?.onGo ?? (lastUsed ? (place: string) => location.assign(homePath(lastUsed.slug, place)) : undefined)
  const homeMenu =
    (home: ApiHomeSummary): MenuOf =>
    (close) => {
      const isOwn = own && home.slug === own.home.slug

      return (
        <HomeMenu
          home={home}
          voss={voss}
          api={api}
          go={(place) => (!isOwn ? location.assign(homePath(home.slug, place)) : place === "/" ? own.onOpen() : own.onGo(place))}
          onProblem={setError}
          close={close}
        />
      )
    }

  const unknown = bootstrap.initial.unknownHome
  const title = adding ? "Add a home" : "Open a home"
  const fieldShown = adding || browsing || query !== "" || homes.length > FIELD_FROM
  const status = lostConnection
    ? "Reconnecting"
    : browsing
      ? !folder
        ? ""
        : folder.exists
          ? rows.length === 0 && "No folder starts with that"
          : "There is no such folder"
      : adding && !adder.searched
        ? "Looking for homes"
        : query.trim() && rows.length === (adding ? byHand.length : 1) && "Nothing matches"
  const detail =
    error ?? (unknown && highlight === null && !query ? `No home named ${unknown}` : fieldShown ? (current?.detail ?? "Type a path, like ~/Work") : null)

  return (
    <>
      <Menu menu={(close) => <VossMenu voss={voss} go={goVoss} close={close} />} data-slot="voss-head" className="shrink-0">
        <Head mark={<VossMark />} tools={<MenuDots label="This voss: its address, audit and settings" className="-mr-2" />}>
          <span className="truncate font-semibold">{voss.name}</span>
        </Head>
      </Menu>

      {/* Hidden, the field still takes the keys: the arrows move, and the first letter typed shows it. */}
      <div
        className={cn(
          "flex shrink-0 items-center gap-2.5 overflow-hidden pr-3 pl-2.5",
          fieldShown ? "h-9 border-t border-border-subtle" : "h-0 opacity-0",
        )}
      >
        <span aria-hidden className={cn(MARK, "text-muted-foreground")}>
          {adding ? <PlusIcon className="size-3.5" /> : <SearchIcon className="size-3.5" />}
        </span>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={title}
          aria-expanded
          aria-controls="home-rows"
          aria-activedescendant={current ? `home-row-${highlighted}` : undefined}
          data-slot="home-search"
          placeholder={title}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-body text-foreground outline-none placeholder:text-subtle-foreground"
        />
        {(query || (addingAsked && homes.length > 0)) && (
          <button
            type="button"
            onClick={back}
            className="cursor-pointer rounded-[4px] px-1 text-meta text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {query ? "Clear" : "Back"}
          </button>
        )}
      </div>

      <div
        ref={listRef}
        id="home-rows"
        role="listbox"
        aria-label={title}
        data-slot="voss-sheet"
        onPointerDown={(e) => {
          // A click on a row must not take the keys away from the field. A right click opens a menu, which takes them.
          if (e.button === 0 && !(e.target as HTMLElement).closest("input")) {
            requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
          }
        }}
        className="min-h-0 overflow-y-auto px-1.5 pb-2"
      >
        {status && (
          <p role="status" className="flex h-8 items-center px-2 text-muted-foreground">
            {status}
          </p>
        )}
        {rows.map((row, i) => (
          <SheetRow
            key={row.key}
            row={row}
            index={i}
            highlighted={i === highlighted}
            busy={adder.busyKey === row.key}
            own={own}
            homeMenu={homeMenu}
            onHighlight={() => setHighlight(i)}
          />
        ))}
      </div>

      {detail && (
        <p
          data-slot="home-detail"
          className={cn(
            "flex h-7 shrink-0 items-center border-t border-border-subtle px-3 text-meta",
            error ? "text-destructive" : "text-muted-foreground",
          )}
        >
          <span className="truncate">{detail}</span>
        </p>
      )}
    </>
  )
}
