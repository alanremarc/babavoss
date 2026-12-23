// The palette: one field and one list, to switch between running babas and to reach everything else by typing

import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary, ApiHomeSummary, StudioBootstrap } from "../../sdk/contracts/index.ts"
import { babaName, changeOf } from "../core/babas.ts"
import { homePath, isPathQuery, pathOfUrl, placeLabel } from "../core/homes.ts"
import {
  firstLevel,
  firstSelected,
  homeForFile,
  type Level,
  levelUp,
  paletteGroups,
  type PaletteRow,
  type PaletteWorld,
  rowsOf,
  stepRow,
} from "../core/palette.ts"
import { type SkillEntry, skillPageOf } from "../core/skill-entry.ts"
import { vossFacts } from "../core/voss-facts.ts"
import { errorText } from "../core/words.ts"
import { HomeMark, HomeName } from "../parts/home-face.tsx"
import { VossMark } from "../parts/voss-face.tsx"
import { isPaletteCovered } from "../parts/dom.ts"
import { pickedHome, pickHome } from "../tab/picked-home.ts"
import { readUsed } from "../tab/used-babas.ts"
import type { VossApi } from "../voss/connection.ts"
import * as requests from "../voss/requests.ts"
import { usePlaceAt } from "../voss/use-place-at.ts"
import type { VossHoldings } from "../voss/use-voss.ts"
import { BabaMenuElsewhere } from "./baba-menu.tsx"
import { HomeMenu } from "./home-menu.tsx"
import { Menu, type MenuOf } from "./menu.tsx"
import { PaletteLine, rowId } from "./palette-row.tsx"
import { SkillMenu } from "./skill-menu.tsx"
import { VossMenu } from "./voss-menu.tsx"

/** The home this browser tab shows. What is done in it needs no new page, and is known best here. */
export interface OwnHome {
  readonly home: ApiHomeSummary
  readonly babas: readonly ApiBabaSummary[]
  readonly entries: readonly SkillEntry[]
  readonly inViewId: string | null
  readonly previousId: string | null
  readonly openingIds: ReadonlySet<string>
  readonly unreadIds: ReadonlySet<string>
  /** On their way in or out. */
  readonly busyIds: ReadonlySet<string>
  /** Skills whose new baba is on its way. */
  readonly openingSkills: ReadonlySet<string>
  readonly onPick: (baba: ApiBabaSummary) => void
  readonly onNew: (skill: string) => void
  readonly onGive: (file: string) => Promise<void>
  /** Shows a page of this home or of the voss, in this tab. */
  readonly go: (place: string) => void
  readonly babaMenu: (baba: ApiBabaSummary) => MenuOf
}

const NONE: ReadonlySet<string> = new Set()

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)

    return () => clearInterval(timer)
  }, [everyMs])

  return now
}

function Key({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <kbd className="font-sans text-foreground/80">{name}</kbd>
      {children}
    </span>
  )
}

/** What Enter does with a row, in a word. */
function verbOf(row: PaletteRow, inView: boolean, atVoss: boolean): string {
  switch (row.kind) {
    case "baba":
      return inView ? "Back" : "Show"
    case "firmware":
      return row.entry.opensBabas ? "New baba" : "Show skill"
    case "file":
      return "New baba"
    case "voss":
      return atVoss ? "Menu" : "Every home"
    default:
      return "Open"
  }
}

/** What the last line says of the selected row. */
function detailOf(row: PaletteRow | undefined): string {
  switch (row?.kind) {
    case "baba":
      return [babaName(row.baba), row.baba.updateFailed || changeOf(row.baba)].filter(Boolean).join(". ")
    case "firmware":
      return row.entry.description
    case "home":
      return row.home.displayPath ?? row.home.path
    case "worktree":
      return row.worktree.displayPath
    case "file":
      return row.place.hasUi ? row.place.displayPath : `It has no screen, only text for agents. ${row.place.displayPath}`
    default:
      return ""
  }
}

export function Palette({
  bootstrap,
  api,
  holdings,
  own,
  alone,
  lostConnection = false,
  onProblem,
  onClose,
}: {
  readonly bootstrap: StudioBootstrap
  readonly api: VossApi
  readonly holdings: VossHoldings
  /** Null on the voss's own page. */
  readonly own: OwnHome | null
  /** Nothing is in view, so the palette is the page and stays open. */
  readonly alone: boolean
  readonly lostConnection?: boolean
  readonly onProblem: (text: string) => void
  readonly onClose: () => void
}) {
  const voss = vossFacts(bootstrap)
  const now = useNow(30_000)
  const ownSlug = own?.home.slug ?? null
  const [level, setLevel] = useState<Level>(() => firstLevel(alone, ownSlug, pickedHome()))
  const [query, setQuery] = useState("")
  /** Null until the person moves, so the palette can propose a row. */
  const [picked, setPicked] = useState<string | null>(null)
  /** The row that waits for the voss, or for another page. */
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [usedAt] = useState(readUsed)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  /** The keys moved the selection, so the list goes with it. */
  const follows = useRef(false)
  /** Enter was pressed on a path the voss has not answered for yet. */
  const waitsForPlace = useRef(false)

  const world = useMemo<PaletteWorld>(() => {
    const { homes, worktrees, babas, firmware } = holdings
    const others = own ? homes.filter((home) => home.slug !== own.home.slug) : homes
    const ownIds = new Set(own?.babas.map((baba) => baba.babaId))

    return {
      homes: own ? [own.home, ...others] : homes,
      worktrees,
      babas: own ? [...own.babas, ...babas.filter((baba) => !ownIds.has(baba.babaId) && !isIn(baba, own.home.slug))] : babas,
      firmware: own ? new Map([...firmware, [own.home.slug, own.entries]]) : firmware,
      ownSlug: own?.home.slug ?? null,
      inViewId: own?.inViewId ?? null,
      previousId: own?.previousId ?? null,
      usedAt,
      openingIds: own?.openingIds ?? NONE,
      vossName: voss.name,
    }
  }, [holdings, own, usedAt, voss.name])

  const atVoss = level.kind === "voss" && !query.trim()
  const isPath = isPathQuery(query)
  const fileSlug = homeForFile(world, level)
  const { place, problem, waiting } = usePlaceAt(api, isPath ? query.trim() : null, fileSlug)
  const groups = paletteGroups(world, level, query, place)
  const rows = rowsOf(groups)
  const selected = picked && rows.some((row) => row.key === picked) ? picked : firstSelected(world, level, query, groups)
  const current = rows.find((row) => row.key === selected)
  const inside = level.kind === "home" ? world.homes.find((home) => home.slug === level.slug) : undefined

  // Opened over a baba, the focus is still in its frame.
  useEffect(() => inputRef.current?.focus({ preventScroll: true }), [])

  useLayoutEffect(() => {
    if (!follows.current) {
      return
    }
    follows.current = false
    if (selected === rows[0]?.key) {
      listRef.current?.scrollTo({ top: 0 })
    } else {
      listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
    }
  }, [rows, selected])

  const type = (text: string) => {
    setQuery(text)
    setPicked(null)
    waitsForPlace.current = false
    listRef.current?.scrollTo({ top: 0 })
  }

  const goTo = (next: Level) => {
    if (alone) {
      // A tab that was reloaded stands where it stood.
      pickHome(next.kind === "home" && next.slug === ownSlug ? next.slug : null)
    }
    setLevel(next)
    type("")
    inputRef.current?.focus({ preventScroll: true })
  }

  /** Runs what ends in another page. The row stays busy until that page is there. */
  const leaveBy = async (key: string, run: () => Promise<string>) => {
    if (busyKey) {
      return
    }
    setBusyKey(key)
    try {
      location.assign(await run())
    } catch (err) {
      setBusyKey(null)
      onProblem(errorText(err))
    }
  }

  const openHome = (slug: string) => {
    pickHome(slug)
    if (own && slug === ownSlug) {
      if (alone) {
        goTo({ kind: "home", slug })
      } else {
        own.go("/")
      }
    } else {
      location.assign(homePath(slug))
    }
  }

  const addHome = (key: string, path: string) =>
    leaveBy(key, async () => {
      const { slug } = await requests.addHome(api, path)
      pickHome(slug)

      return homePath(slug)
    })

  const makeBaba = (key: string, entry: SkillEntry, slug: string) => {
    if (own && slug === ownSlug) {
      own.onNew(entry.skill)
    } else {
      void leaveBy(key, async () => pathOfUrl((await requests.openBaba(api, slug, entry.skill)).studioUrl))
    }
  }

  const giveFile = async (key: string, file: string, slug: string) => {
    if (own && slug === ownSlug) {
      setBusyKey(key)
      await own.onGive(file)
      setBusyKey(null)
    } else {
      await leaveBy(key, async () => pathOfUrl((await requests.giveFile(api, slug, file)).studioUrl))
    }
  }

  /** Opens the menu of the selected row. */
  const openMenu = () => listRef.current?.querySelector<HTMLElement>('[aria-selected="true"] [data-actions]')?.click()

  const run = (row: PaletteRow) => {
    if (busyKey) {
      return
    }
    switch (row.kind) {
      case "baba":
        if (own && row.slug === ownSlug) {
          own.onPick(row.baba)
        } else {
          setBusyKey(row.key)
          location.assign(pathOfUrl(row.baba.studioUrl))
        }
        break
      case "firmware":
        if (row.entry.opensBabas) {
          makeBaba(row.key, row.entry, row.slug)
        } else {
          own?.go(skillPageOf(row.entry))
        }
        break
      case "home":
        openHome(row.home.slug)
        break
      case "worktree":
        void addHome(row.key, row.worktree.path)
        break
      case "folder":
        void addHome(row.key, row.place.path)
        break
      case "file":
        void giveFile(row.key, row.place.path, row.slug)
        break
      case "voss":
        if (atVoss) {
          setPicked(row.key)
          openMenu()
        } else {
          goTo({ kind: "voss" })
        }
    }
  }
  const runRef = useRef(run)
  runRef.current = run

  useEffect(() => {
    if (!waiting && waitsForPlace.current) {
      waitsForPlace.current = false
      if (current) {
        runRef.current(current)
      }
    }
  }, [current, waiting])

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || isPaletteCovered()) {
      return
    }
    const input = e.currentTarget
    const atEnd = input.selectionStart === query.length && input.selectionEnd === query.length
    const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey

    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && plain) {
      e.preventDefault()
      follows.current = true
      setPicked(stepRow(rows, selected, e.key === "ArrowDown" ? 1 : -1))
    } else if (e.key === "Enter") {
      e.preventDefault()
      if (waiting) {
        waitsForPlace.current = true
      } else if (current) {
        run(current)
      }
    } else if (e.key === "Tab" && plain && current?.kind === "home") {
      e.preventDefault()
      goTo({ kind: "home", slug: current.home.slug })
    } else if (e.key === "Backspace" && !query && level.kind !== "voss") {
      e.preventDefault()
      // A key held down to clear the text stops there.
      if (!e.repeat) {
        goTo(levelUp(level))
      }
    } else if ((e.key === "ArrowRight" && plain && atEnd) || e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      e.preventDefault()
      openMenu()
    } else if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      if (!alone) {
        onClose()
      } else if (query) {
        type("")
      } else if (level.kind === "home") {
        goTo(levelUp(level))
      }
    }
  }

  const openedLast = world.homes.reduce<ApiHomeSummary | undefined>((last, home) => (!last || home.lastSeenAt > last.lastSeenAt ? home : last), undefined)
  // The pages of the voss are shown inside a home: this tab's own, or the one opened last.
  const goVoss = own?.go ?? (openedLast ? (to: string) => location.assign(homePath(openedLast.slug, to)) : undefined)
  const vossMenu: MenuOf = (close) => <VossMenu voss={voss} go={goVoss} close={close} />
  const homeMenu =
    (home: ApiHomeSummary): MenuOf =>
    (close) => (
      <HomeMenu
        home={home}
        voss={voss}
        api={api}
        inView={level.kind === "home" && level.slug === home.slug}
        go={(to) => (to === "/" ? openHome(home.slug) : own && home.slug === ownSlug ? own.go(to) : location.assign(homePath(home.slug, to)))}
        onProblem={onProblem}
        close={close}
      />
    )
  const menuOf = (row: PaletteRow): MenuOf | null => {
    switch (row.kind) {
      case "baba":
        return own && row.slug === ownSlug ? own.babaMenu(row.baba) : () => <BabaMenuElsewhere baba={row.baba} />
      case "firmware":
        return (close) => (
          <SkillMenu
            entry={row.entry}
            go={(to) => (own && row.slug === ownSlug ? own.go(to) : location.assign(homePath(row.slug, to)))}
            onNew={() => makeBaba(row.key, row.entry, row.slug)}
            close={close}
          />
        )
      case "home":
        return homeMenu(row.home)
      case "voss":
        return vossMenu
      default:
        return null
    }
  }
  const isBusy = (row: PaletteRow): boolean =>
    busyKey === row.key ||
    (row.kind === "baba" && Boolean(own?.busyIds.has(row.baba.babaId))) ||
    (row.kind === "firmware" && row.slug === ownSlug && Boolean(own?.openingSkills.has(row.entry.skill)))

  const unknown = bootstrap.initial.unknownHome
  const status = lostConnection
    ? "Reconnecting"
    : isPath && waiting
      ? ""
      : isPath && place?.kind === "firmware" && !fileSlug
        ? `${place.name}: ${place.description ?? ""} Go into a home first, then give this path to make a baba there.`
        : isPath && problem && rows.length === 0
          ? problem.slice(0, 1).toUpperCase() + problem.slice(1)
          : rows.length > 0 && !(world.homes.length === 0 && !query)
            ? alone && unknown && !query
              ? `This voss has no home named ${unknown}`
              : ""
            : query.trim()
              ? "Nothing matches"
              : level.kind === "home"
                ? "This home has no babas yet, and no firmware to make one from. Type the path of a firmware file, or ask your agent to write one."
                : "No home is open yet. Type the path of a folder to open it as one."
  const name = inside ? `Find in ${placeLabel(inside)}` : "Find a baba or a home, or type a path"
  const detail = detailOf(current)

  return (
    <section
      role={alone ? undefined : "dialog"}
      aria-modal={alone ? undefined : true}
      aria-label={alone ? "Babas and homes" : "Switch to a baba"}
      data-slot="palette"
      data-level={level.kind}
      onPointerDown={(e) => {
        // A click on a row must not take the keys away from the field. A right click opens a menu, which takes them.
        if (e.button === 0 && !(e.target as HTMLElement).closest("input")) {
          e.preventDefault()
          inputRef.current?.focus({ preventScroll: true })
        }
      }}
      className="pointer-events-auto flex max-h-full w-full flex-col overflow-hidden rounded-[13px] border border-border bg-popover text-body text-popover-foreground shadow-popover"
    >
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border-subtle pr-3 pl-3.5">
        <Menu menu={vossMenu} side="bottom" className="flex shrink-0">
          <button
            type="button"
            tabIndex={-1}
            data-slot="palette-voss"
            aria-label={`${voss.name}: every home`}
            title={voss.name}
            onClick={() => goTo({ kind: "voss" })}
            className="cursor-pointer text-muted-foreground hover:text-foreground"
          >
            <VossMark />
          </button>
        </Menu>
        {inside && (
          <Menu menu={homeMenu(inside)} side="bottom" data-slot="palette-inside" className="flex max-w-[45%] min-w-0 shrink-0 items-center gap-1.5">
            <span className="text-subtle-foreground select-none">/</span>
            <HomeMark place={inside} />
            <span className="flex min-w-0 items-baseline gap-1.5 font-medium">
              <HomeName place={inside} />
            </span>
            <span className="text-subtle-foreground select-none">/</span>
          </Menu>
        )}
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={name}
          aria-expanded
          aria-autocomplete="list"
          aria-controls="palette-list"
          aria-activedescendant={current ? rowId(current.key) : undefined}
          data-slot="palette-field"
          placeholder={name}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-body text-foreground outline-none placeholder:text-subtle-foreground"
        />
      </div>

      <div ref={listRef} id="palette-list" role="listbox" aria-label={name} className="min-h-0 overflow-y-auto overscroll-contain px-1.5 py-1.5">
        {groups.map((group) => (
          <div key={group.key} role="group" aria-label={group.label} data-group={group.key} className="flex flex-col not-first:pt-1.5">
            {group.label && (
              <div aria-hidden className="flex items-baseline gap-2 px-2 pt-1 pb-1 text-meta text-muted-foreground">
                {group.label}
                {group.more && <span className="text-subtle-foreground">{group.more} more, type to find one</span>}
              </div>
            )}
            {group.rows.map((row) => (
              <PaletteLine
                key={row.key}
                row={row}
                state={{
                  selected: row.key === selected,
                  busy: isBusy(row),
                  inView: row.kind === "baba" && row.baba.babaId === world.inViewId,
                  unread: row.kind === "baba" && Boolean(own?.unreadIds.has(row.baba.babaId)),
                  named: query.trim() !== "",
                  now,
                  atVoss,
                }}
                menu={menuOf(row)}
                vossName={voss.name}
                onSelect={() => setPicked(row.key)}
                onRun={() => run(row)}
                onEnter={row.kind === "home" ? () => goTo({ kind: "home", slug: row.home.slug }) : undefined}
              />
            ))}
          </div>
        ))}
        <p role="status" className={cn("px-2 py-1.5 text-muted-foreground", !status && "sr-only")}>
          {status}
        </p>
      </div>

      <footer data-slot="palette-foot" className="flex h-8 shrink-0 items-center gap-3 border-t border-border-subtle px-3.5 text-meta text-muted-foreground">
        <span className="min-w-0 flex-1 truncate" title={detail}>
          {detail}
        </span>
        <span aria-hidden className="flex shrink-0 items-center gap-3">
          {current && <Key name="↵">{verbOf(current, current.kind === "baba" && current.baba.babaId === world.inViewId, atVoss)}</Key>}
          {current?.kind === "home" && <Key name="Tab">Look inside</Key>}
          {current && menuOf(current) && !(current.kind === "voss" && atVoss) && <Key name="→">Menu</Key>}
          {!query && level.kind !== "voss" && <Key name="⌫">Up</Key>}
        </span>
      </footer>
    </section>
  )
}

const isIn = (baba: ApiBabaSummary, slug: string): boolean => pathOfUrl(baba.studioUrl).split("/")[1] === encodeURIComponent(slug)
