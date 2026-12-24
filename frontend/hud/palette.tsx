// The palette: one field and one list, to switch between running babas and to reach everything else by typing

import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary, ApiFolder } from "../../sdk/contracts/index.ts"
import { babaName, changeOf } from "../core/babas.ts"
import { folderAt, folderLabel, isPathQuery } from "../core/folders.ts"
import {
  firstLevel,
  firstSelected,
  folderForFile,
  type Level,
  pageLevel,
  paletteGroups,
  type PaletteRow,
  type PaletteWorld,
  rowsOf,
  stepRow,
} from "../core/palette.ts"
import { toolPageOf } from "../core/tool-entry.ts"
import { folderOf, placeIn } from "../core/studio-routes.ts"
import { vossFacts } from "../core/voss-facts.ts"
import { FolderMark, FolderName } from "../parts/folder-face.tsx"
import { VossMark } from "../parts/voss-face.tsx"
import { isPaletteCovered } from "../parts/dom.ts"
import { useStudio } from "../tab/context.ts"
import { startKey } from "../tab/use-babas.ts"
import { readUsed } from "../tab/used-babas.ts"
import { usePlaceAt } from "../voss/use-place-at.ts"
import { FolderMenu } from "./folder-menu.tsx"
import { Menu, type MenuOf } from "./menu.tsx"
import { PaletteLine, rowId } from "./palette-row.tsx"
import { ToolMenu } from "./tool-menu.tsx"
import { VossMenu } from "./voss-menu.tsx"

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
      return row.entry.opensBabas ? "New baba" : "Show tool"
    case "file":
      return "New baba"
    case "voss":
      return atVoss ? "Menu" : "Every folder"
    default:
      return "Open"
  }
}

/** What the last line says of the selected row. */
function detailOf(row: PaletteRow | undefined): string {
  switch (row?.kind) {
    case "baba":
      return [babaName(row.baba), row.baba.waits ? `Waits. ${row.baba.waits}` : changeOf(row.baba)].filter(Boolean).join(". ")
    case "firmware":
      return row.entry.description
    case "folder":
      return row.folder.displayPath
    case "file":
      return row.place.hasUi ? row.place.displayPath : `It has no screen, only text for agents. ${row.place.displayPath}`
    default:
      return ""
  }
}

export function Palette({
  alone,
  inViewId,
  previousId,
  babaMenu,
  onPick,
  onClose,
}: {
  /** Nothing is in view, so the palette is the page and stays open. */
  readonly alone: boolean
  readonly inViewId: string | null
  /** The baba that was in view before that one, or last when none is. */
  readonly previousId: string | null
  readonly babaMenu: (baba: ApiBabaSummary) => MenuOf
  readonly onPick: (baba: ApiBabaSummary) => void
  readonly onClose: () => void
}) {
  const {
    api,
    babas,
    bootstrap,
    closingIds,
    entriesIn,
    folders,
    here,
    look,
    navigate,
    newBaba,
    newBabaOfFile,
    openingIds,
    pendingIds,
    route,
    startingKeys,
    unreadIds,
    worktrees,
  } = useStudio()
  const voss = vossFacts(bootstrap)
  const now = useNow(30_000)
  const [lookedAt, setLookedAt] = useState<Level>(() => firstLevel(here))
  // As the page, the palette stands where the address says.
  const level = alone ? pageLevel(folderOf(route)) : lookedAt
  const [query, setQuery] = useState("")
  /** Null until the person moves, so the palette can propose a row. */
  const [picked, setPicked] = useState<string | null>(null)
  const [usedAt] = useState(readUsed)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  /** The keys moved the selection, so the list goes with it. */
  const follows = useRef(false)
  /** Enter was pressed on a path the voss has not answered for yet. */
  const waitsForPlace = useRef(false)

  const world = useMemo<PaletteWorld>(
    () => ({ folders, worktrees, babas, firmware: entriesIn, here, inViewId, previousId, usedAt, openingIds, vossName: voss.name }),
    [babas, entriesIn, folders, here, inViewId, openingIds, previousId, usedAt, voss.name, worktrees],
  )

  const atVoss = level.kind === "voss" && !query.trim()
  const isPath = isPathQuery(query)
  const into = folderForFile(world, level)
  const { place, problem, waiting } = usePlaceAt(api, isPath ? query.trim() : null, into)
  const groups = paletteGroups(world, level, query, place)
  const rows = rowsOf(groups)
  const selected = picked && rows.some((row) => row.key === picked) ? picked : firstSelected(world, level, query, groups)
  const current = rows.find((row) => row.key === selected)
  const inside = level.kind === "folder" ? folderAt([...folders, ...worktrees], level.path) : undefined

  // A folder that is not listed yet, or that no baba points at, has its firmware read when the person looks inside.
  const lookedInside = level.kind === "folder" ? level.path : isPath && place?.kind === "folder" ? place.path : null
  useEffect(() => {
    if (lookedInside) {
      void look(lookedInside)
    }
  }, [look, lookedInside])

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
      navigate(placeIn("/", next.kind === "folder" ? next.path : null))
    } else {
      setLookedAt(next)
    }
    type("")
    inputRef.current?.focus({ preventScroll: true })
  }

  /** Shows a place in this tab. A palette that is the page already starts over there. */
  const go = (to: string) => {
    navigate(to)
    type("")
  }

  /** Opens the menu of the selected row. */
  const openMenu = () => listRef.current?.querySelector<HTMLElement>('[aria-selected="true"] [data-actions]')?.click()

  const isBusy = (row: PaletteRow): boolean => {
    switch (row.kind) {
      case "baba":
        return pendingIds.has(row.baba.babaId) || closingIds.has(row.baba.babaId)
      case "firmware":
        return startingKeys.has(startKey(row.entry.tool, row.into))
      case "file":
        return startingKeys.has(startKey(row.place.path, row.into))
      default:
        return false
    }
  }

  const run = (row: PaletteRow) => {
    if (isBusy(row)) {
      return
    }
    switch (row.kind) {
      case "baba":
        onPick(row.baba)
        break
      case "firmware":
        if (row.entry.opensBabas) {
          void newBaba(row.entry.tool, row.into)
        } else {
          go(placeIn(toolPageOf(row.entry), row.into))
        }
        break
      case "folder":
        go(placeIn("/", row.folder.path))
        break
      case "file":
        void newBabaOfFile(row.place.path, row.into)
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
    } else if (e.key === "Tab" && plain && current?.kind === "folder") {
      e.preventDefault()
      goTo({ kind: "folder", path: current.folder.path })
    } else if (e.key === "Backspace" && !query && level.kind !== "voss") {
      e.preventDefault()
      // A key held down to clear the text stops there.
      if (!e.repeat) {
        goTo({ kind: "voss" })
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
      } else if (level.kind === "folder") {
        goTo({ kind: "voss" })
      }
    }
  }

  const vossMenu: MenuOf = (close) => <VossMenu voss={voss} go={go} close={close} />
  const folderMenu =
    (folder: ApiFolder): MenuOf =>
    (close) => <FolderMenu folder={folder} inView={folder.path === inside?.path} go={go} close={close} />
  const menuOf = (row: PaletteRow): MenuOf | null => {
    switch (row.kind) {
      case "baba":
        return babaMenu(row.baba)
      case "firmware":
        return (close) => (
          <ToolMenu entry={row.entry} go={(to) => go(placeIn(to, row.into))} onNew={() => void newBaba(row.entry.tool, row.into)} close={close} />
        )
      case "folder":
        return folderMenu(row.folder)
      case "voss":
        return vossMenu
      default:
        return null
    }
  }

  const statusLine = (): string => {
    if (isPath) {
      return waiting
        ? ""
        : place?.kind === "firmware" && !into
          ? `${place.name}: ${place.description ?? ""} Go into a folder first, then type this path to start a baba there.`
          : problem && rows.length === 0
            ? problem.slice(0, 1).toUpperCase() + problem.slice(1)
            : ""
    }
    if (query.trim()) {
      return rows.length === 0 ? "Nothing matches" : ""
    }
    if (level.kind === "folder" && rows.every((row) => row.kind === "folder")) {
      return "This folder has no babas yet, and no firmware to make one from. Type the path of a firmware file, or ask your agent to write one."
    }

    return level.kind === "voss" && folders.length === 0 ? "This voss has no babas yet. Type the path of a folder to start one there." : ""
  }
  const status = statusLine()
  const name = inside ? `Find in ${folderLabel(inside)}` : "Find a baba or a folder, or type a path"
  const detail = detailOf(current)

  return (
    <section
      role={alone ? undefined : "dialog"}
      aria-modal={alone ? undefined : true}
      aria-label={alone ? "Babas and folders" : "Switch to a baba"}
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
            aria-label={`${voss.name}: every folder`}
            title={voss.name}
            onClick={() => goTo({ kind: "voss" })}
            className="cursor-pointer text-muted-foreground hover:text-foreground"
          >
            <VossMark />
          </button>
        </Menu>
        {inside && (
          <Menu menu={folderMenu(inside)} side="bottom" data-slot="palette-inside" className="flex max-w-[45%] min-w-0 shrink-0 items-center gap-1.5">
            <span className="text-subtle-foreground select-none">/</span>
            <FolderMark folder={inside} />
            <span className="flex min-w-0 items-baseline gap-1.5 font-medium">
              <FolderName folder={inside} />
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
                  inView: row.kind === "baba" && row.baba.babaId === inViewId,
                  unread: row.kind === "baba" && unreadIds.has(row.baba.babaId),
                  named: query.trim() !== "",
                  now,
                  atVoss,
                }}
                menu={menuOf(row)}
                vossName={voss.name}
                onSelect={() => setPicked(row.key)}
                onRun={() => run(row)}
                onEnter={row.kind === "folder" ? () => goTo({ kind: "folder", path: row.folder.path }) : undefined}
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
          {current && <Key name="↵">{verbOf(current, current.kind === "baba" && current.baba.babaId === inViewId, atVoss)}</Key>}
          {current?.kind === "folder" && <Key name="Tab">Look inside</Key>}
          {current && menuOf(current) && !(current.kind === "voss" && atVoss) && <Key name="→">Menu</Key>}
          {!query && level.kind !== "voss" && <Key name="⌫">Up</Key>}
        </span>
      </footer>
    </section>
  )
}
