// The sheet of the voss: every home with the babas awake in it, and the way to add a home or browse to a folder

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react"
import {
  ChevronRightIcon,
  CornerLeftUpIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderSearchIcon,
  Loader2Icon,
  PlusIcon,
  SearchIcon,
} from "lucide-react"
import { cn } from "babavoss/ui"
import type {
  ApiBabaSummary,
  ApiFsBrowseResponse,
  ApiFsDiscoverResponse,
  ApiFsPickResponse,
  ApiHomeSummary,
  FsDirectoryEntry,
} from "../../sdk/contracts/index.ts"
import { BabaAvatar } from "../baba-avatar.tsx"
import type { StudioBootstrap } from "../context.tsx"
import { folderQuery, homePath, isPathQuery, type Place, placeParts, placeRows } from "../homes.ts"
import type { HostApi } from "../host-connection.ts"
import { BranchName } from "../icons.tsx"
import { HIGHLIGHT } from "../list-row.ts"
import { plural } from "../skills/parts.tsx"
import { BabaMenuElsewhere } from "./baba-menu.tsx"
import { babaHint } from "./baba-row.tsx"
import { Menu, MenuDots, type MenuOf } from "./menu.tsx"
import { HomeMenu, type VossFacts, vossFacts, VossMenu } from "./menus.tsx"
import { Head, HomeMark, MARK, SHEET_ROW, VossMark } from "./parts.tsx"
import { useVoss } from "./use-voss.ts"

/** With more homes than this, the field to find one shows before anything is typed. */
const FIELD_FROM = 8
/** A home shows this many of its awake babas, and counts the rest. */
const PILLS = 5

/** One line of the sheet. Whatever it stands for, a click and Enter do the same thing. */
interface Row {
  readonly key: string
  readonly mark: ReactNode
  readonly label: ReactNode
  readonly note?: ReactNode
  /** Said in the last line while the row is highlighted. */
  readonly detail?: string
  readonly quiet?: boolean
  /** A git worktree under its repository, set in by one step. */
  readonly nested?: boolean
  /** The home the row opens, which makes it a real link. */
  readonly home?: ApiHomeSummary
  /** The babas awake in that home. */
  readonly awake?: readonly ApiBabaSummary[]
  readonly run: () => void
  /** Goes inside the folder instead: Tab, or the arrow at the end of the row. */
  readonly enter?: () => void
}

/** The home this browser tab hosts. Going to it, or to one of its babas, needs no new page. */
export interface OwnHome {
  readonly home: ApiHomeSummary
  readonly babas: readonly ApiBabaSummary[]
  readonly onOpen: () => void
  readonly onOpenBaba: (babaId: string) => void
  /** Shows a page of this home or of the voss, in this tab. */
  readonly onGo: (place: string) => void
  /** The menu of one of its babas. */
  readonly babaMenu: (baba: ApiBabaSummary) => MenuOf
}

function PlaceName({ place, nested }: { readonly place: Place; readonly nested: boolean }) {
  const { name, branch } = placeParts(place)

  return (
    <>
      {!nested && <span className="font-medium">{name}</span>}
      {branch && <BranchName branch={branch} icon={false} className={cn("text-body text-foreground/80", !nested && "ml-2")} />}
    </>
  )
}

/** The avatar of a home. One that is not in the list yet is drawn in outline. */
function placeMark(place: Place, listed: boolean): ReactNode {
  return <HomeMark place={place} className={cn(!listed && "bg-transparent text-muted-foreground ring-1 ring-border ring-inset")} />
}

function foundDetail(entry: FsDirectoryEntry): string {
  const skills = entry.babaCount || entry.skillCount

  return skills > 0 ? `${entry.displayPath} · ${plural(skills, "skill")}` : entry.displayPath
}

/** Folders on this computer that look like homes, read once. Null until known. */
function useFound(api: HostApi): ApiFsDiscoverResponse | null {
  const [found, setFound] = useState<ApiFsDiscoverResponse | null>(null)

  useEffect(() => {
    let gone = false
    api<ApiFsDiscoverResponse>("/__api/fs/discover").then(
      (res) => !gone && setFound(res),
      () => !gone && setFound({ userHomeDir: "", nativePickerSupported: false, homes: [] }),
    )

    return () => {
      gone = true
    }
  }, [api])

  return found
}

/** The folder a path in the field leads to. While the next one is read, the last one stays and is `stale`. */
function useFolder(api: HostApi, path: string | null): { readonly folder: ApiFsBrowseResponse | null; readonly stale: boolean } {
  const [read, setRead] = useState<{ readonly path: string; readonly folder: ApiFsBrowseResponse } | null>(null)

  useEffect(() => {
    if (path === null) {
      setRead(null)

      return
    }
    let stale = false
    const timer = setTimeout(() => {
      api<ApiFsBrowseResponse>(`/__api/fs/browse?path=${encodeURIComponent(path)}`).then(
        (folder) => !stale && setRead({ path, folder }),
        () => {},
      )
    }, 60)

    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [api, path])

  return { folder: read?.folder ?? null, stale: path !== null && read?.path !== path }
}

/** The babas awake in one home. Each opens with one click, from any home, and has its menu here too. */
function AwakePills({ babas, own }: { readonly babas: readonly ApiBabaSummary[]; readonly own?: OwnHome | undefined }) {
  const shown = babas.slice(0, PILLS)

  return (
    <span data-slot="home-awake" className="flex shrink-0 items-center gap-1 pr-1.5">
      {shown.map((baba) => (
        <Menu key={baba.babaId} side="bottom" menu={own ? own.babaMenu(baba) : () => <BabaMenuElsewhere baba={baba} />} className="flex">
          <a
            href={new URL(baba.studioUrl, location.href).pathname}
            tabIndex={-1}
            title={babaHint(baba)}
            aria-label={babaHint(baba)}
            data-baba-id={baba.babaId}
            onClick={(e) => {
              if (own && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) {
                e.preventDefault()
                own.onOpenBaba(baba.babaId)
              }
            }}
            className="block rounded-full outline-none hover:ring-[1.5px] hover:ring-foreground hover:ring-offset-2 hover:ring-offset-popover"
          >
            <BabaAvatar baba={baba} className="h-4.5" />
          </a>
        </Menu>
      ))}
      {babas.length > shown.length && <span className="pl-0.5 text-meta text-muted-foreground tabular-nums">+{babas.length - shown.length}</span>}
    </span>
  )
}

function SheetRow({
  row,
  index,
  highlighted,
  busy,
  own,
  homeMenu,
  onHighlight,
}: {
  readonly row: Row
  readonly index: number
  readonly highlighted: boolean
  readonly busy: boolean
  readonly own?: OwnHome | undefined
  /** The menu of the home a row stands for. */
  readonly homeMenu: (home: ApiHomeSummary) => MenuOf
  readonly onHighlight: () => void
}) {
  const { home } = row
  const isOwn = Boolean(home && own && home.slug === own.home.slug)
  const className = cn(SHEET_ROW, row.quiet ? "text-muted-foreground" : "text-foreground", row.nested && "pl-5")
  const content = (
    <>
      <span aria-hidden className={cn(MARK, "text-muted-foreground [&_svg]:size-3.5")}>
        {busy ? <Loader2Icon className="animate-spin" /> : row.mark}
      </span>
      <span className={cn("min-w-0 flex-1 truncate", home && !home.exists && "line-through opacity-60")}>{row.label}</span>
      {row.note && <span className="shrink-0 text-meta text-muted-foreground tabular-nums">{row.note}</span>}
    </>
  )

  const line = {
    id: `home-row-${index}`,
    role: "option",
    "aria-selected": highlighted,
    "aria-current": isOwn || undefined,
    "data-slot": "home-row",
    "data-row": row.key,
    onPointerMove: onHighlight,
    className: cn("flex items-center rounded-[7px] data-menu-open:bg-foreground/[0.07]", highlighted && HIGHLIGHT),
  } as const
  const inside = (
    <>
      {home ? (
        <a
          href={homePath(home.slug)}
          tabIndex={-1}
          title={home.displayPath ?? home.path}
          onClick={(e) => {
            if (isOwn && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) {
              e.preventDefault()
              row.run()
            }
          }}
          className={className}
        >
          {content}
        </a>
      ) : (
        <button type="button" tabIndex={-1} onClick={row.run} className={className}>
          {content}
        </button>
      )}
      {row.awake && row.awake.length > 0 && <AwakePills babas={row.awake} own={isOwn ? own : undefined} />}
      {row.enter && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Look inside"
          title="Look inside (Tab)"
          onClick={row.enter}
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-[7px] text-muted-foreground hover:text-foreground"
        >
          <ChevronRightIcon className="size-3.5" aria-hidden />
        </button>
      )}
    </>
  )

  return home ? (
    <Menu menu={homeMenu(home)} {...line}>
      {inside}
    </Menu>
  ) : (
    <div {...line}>{inside}</div>
  )
}

export function VossSheet({
  bootstrap,
  api,
  changed,
  own,
  lostConnection = false,
}: {
  readonly bootstrap: StudioBootstrap
  readonly api: HostApi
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
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const waitingKey = useRef<"run" | "enter" | null>(null)

  const browsing = isPathQuery(query)
  const adding = addingAsked || homes.length === 0
  const found = useFound(api)
  const { folder, stale } = useFolder(api, browsing ? query.trim() : null)
  const listed = new Map(homes.map((p) => [p.path, p]))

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

  const add = async (key: string, path: string, name?: string) => {
    const known = listed.get(path)
    if (known) {
      open(known)

      return
    }
    setBusyKey(key)
    setError(null)
    try {
      open(
        await api<ApiHomeSummary>("/__api/homes", {
          method: "POST",
          body: JSON.stringify({ path, ...(name ? { name } : {}) }),
        }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusyKey(null)
    }
  }

  const askSystem = async () => {
    setBusyKey("system")
    setError(null)
    try {
      const picked = await api<ApiFsPickResponse>("/__api/fs/pick", {
        method: "POST",
        headers: { "x-baba-consent": "user-confirmed" },
        body: "{}",
      })
      if (picked.path) {
        await add("system", picked.path)
      } else if (!picked.supported) {
        setError(picked.message ?? "This computer has no folder dialog to open")
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyKey(null)
    }
  }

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

  const missing = (found?.homes ?? []).filter((entry) => !listed.has(entry.path))
  const foundRows = (): readonly Row[] =>
    placeRows(missing, query).map(({ place, nested }) => ({
      key: place.path,
      mark: placeMark(place, false),
      label: <PlaceName place={place} nested={nested} />,
      note: adding ? undefined : "add",
      detail: foundDetail(place),
      nested,
      run: () => void add(place.path, place.path, place.name),
      enter: () => type(folderQuery(place.path, found?.userHomeDir ?? "")),
    }))

  const folderRows = (): readonly Row[] => {
    if (!folder) {
      return []
    }
    const { current, entries, userHomeDir, parentDir, prefix } = folder

    return [
      ...(current && !prefix
        ? [
            {
              key: "here",
              mark: listed.has(current.path) ? <FolderOpenIcon /> : <PlusIcon />,
              label: `${listed.has(current.path) ? "Open" : "Add"} ${placeParts(current).name}`,
              detail: foundDetail(current),
              run: () => void add("here", current.path, current.name),
            },
          ]
        : []),
      ...(parentDir && !prefix
        ? [
            {
              key: "up",
              mark: <CornerLeftUpIcon />,
              label: "Up",
              detail: folderQuery(parentDir, userHomeDir),
              quiet: true,
              run: () => type(folderQuery(parentDir, userHomeDir)),
            },
          ]
        : []),
      ...entries.map((entry): Row => {
        const enter = () => type(folderQuery(entry.path, userHomeDir))
        const isHome = entry.isGit || entry.babaCount > 0 || entry.skillCount > 0
        const known = listed.has(entry.path)

        return {
          key: entry.path,
          mark: isHome ? placeMark(entry, known) : <FolderIcon />,
          label: isHome ? <PlaceName place={entry} nested={false} /> : entry.name,
          note: isHome ? (known ? "open" : "add") : undefined,
          detail: foundDetail(entry),
          run: isHome ? () => void add(entry.path, entry.path, entry.name) : enter,
          enter,
        }
      }),
    ]
  }

  const browseRow: Row = {
    key: "browse",
    mark: <FolderSearchIcon />,
    label: "Browse folders",
    detail: "Or type a path, like ~/Work",
    quiet: true,
    run: () => type("~/"),
  }
  const systemRow: Row = {
    key: "system",
    mark: <FolderOpenIcon />,
    label: "Choose in the system dialog",
    detail: "Opens this computer's own folder dialog",
    quiet: true,
    run: () => void askSystem(),
  }
  const addRow: Row = {
    key: "add",
    mark: <PlusIcon />,
    label: "Add home",
    note: missing.length > 0 ? `${missing.length} found` : undefined,
    detail: "Homes on this computer that are not in the list yet",
    quiet: true,
    run: () => {
      setAddingAsked(true)
      type("")
    },
  }
  const byHand = [browseRow, ...(found?.nativePickerSupported ? [systemRow] : [])]
  const rows: readonly Row[] = browsing
    ? folderRows()
    : adding
      ? [...foundRows(), ...byHand]
      : query.trim()
        ? [...homeRows(), ...foundRows(), browseRow]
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
    if (e.nativeEvent.isComposing || busyKey) {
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

  const voss: VossFacts = vossFacts(bootstrap)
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

  const unknown = bootstrap.initial?.unknownHome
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
      : adding && !found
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
            busy={busyKey === row.key}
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
