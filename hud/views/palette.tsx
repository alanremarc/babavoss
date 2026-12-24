// The palette: one field and one list to switch sessions, start new ones, and move between workdirs

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { KeyboardEvent, ReactNode } from "react"
import { FolderIcon, ScrollTextIcon, SearchIcon, SettingsIcon, XIcon } from "lucide-react"
import { buildPalette, selectableRows, stepRow } from "../core/palette.ts"
import type { PaletteRow, PaletteSection } from "../core/palette.ts"
import { cn } from "../ui/cn.ts"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog.tsx"
import { useHud } from "./context.ts"
import { RouteLink } from "./marks.tsx"
import { PaletteLine, rowId } from "./palette-row.tsx"
import { focusScreen } from "./screen-frame.tsx"
import { skillsKey } from "./use-hud-data.ts"
import { useNow } from "./use-now.ts"
import { useSessionSearch } from "./use-session-search.ts"

const PALETTE_FIELD = "palette-field"

export function focusPaletteField(): void {
  document.querySelector<HTMLInputElement>(`[data-slot="${PALETTE_FIELD}"]`)?.focus({ preventScroll: true })
}

/** What Enter does with a row. */
function verbOf(row: PaletteRow): string {
  if (row.kind === "session") return row.isCurrent ? "Back" : "Open"

  return row.kind === "skill" ? "New session" : "Go to workdir"
}

function Hint({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <kbd className="font-sans text-foreground/80">{name}</kbd>
      {children}
    </span>
  )
}

const ICON_LINK =
  "grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"

/** Worktrees of several repositories are listed under the name of each. */
function repoHeadings(section: PaletteSection): ReadonlyMap<string, string> {
  if (section.id !== "worktrees") return new Map()
  const roots = new Map<string, string>()
  for (const row of section.rows) {
    const root = row.kind === "workdir" ? row.workdir.repoRoot : undefined
    if (root && !roots.has(root)) roots.set(root, row.key)
  }

  return roots.size > 1 ? new Map([...roots].map(([root, key]) => [key, root.slice(root.lastIndexOf("/") + 1)])) : new Map()
}

export function Palette({
  currentId,
  workdir: firstWorkdir,
  isPage,
  onWorkdir,
  onClose,
}: {
  /** The session in view. */
  readonly currentId?: string | undefined
  readonly workdir: string | undefined
  /** The palette is the whole page, so it stays open. */
  readonly isPage: boolean
  /** The person moved to another workdir, or to all of them. */
  readonly onWorkdir: (path: string | undefined) => void
  readonly onClose: () => void
}) {
  const { actions, client, data, recent } = useHud()
  const { lookUpSkills, sessions, skillsIn, workdirs } = data
  const now = useNow()
  const [workdir, setWorkdir] = useState(firstWorkdir)
  const [moved, setMoved] = useState(false)
  const [query, setQuery] = useState("")
  /** Null until the person moves, so that the palette can propose a row. */
  const [pickedKey, setPickedKey] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const followsKeys = useRef(false)
  const search = useSessionSearch(client, query)
  const skills = skillsIn.get(skillsKey(workdir))

  useEffect(() => lookUpSkills(workdir), [lookUpSkills, workdir])

  const { sections, selectedKey: proposedKey } = useMemo(
    () =>
      buildPalette({
        sessions: sessions ?? [],
        skills: skills ?? [],
        ...workdirs,
        ...(workdir ? { workdir } : {}),
        ...(currentId ? { currentId } : {}),
        moved,
        recent,
        query,
        matches: search.matches,
      }),
    [currentId, moved, query, recent, search.matches, sessions, skills, workdir, workdirs],
  )
  const rows = selectableRows(sections)
  const selectedKey = rows.some((row) => row.key === pickedKey) ? pickedKey : proposedKey
  const selected = rows.find((row) => row.key === selectedKey)
  const here = [...workdirs.workdirs, ...workdirs.worktrees].find((info) => info.path === workdir)

  useLayoutEffect(() => {
    if (!followsKeys.current) return
    followsKeys.current = false
    if (selectedKey === rows[0]?.key) listRef.current?.scrollTo({ top: 0 })
    else listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [rows, selectedKey])

  const type = (text: string) => {
    setQuery(text)
    setPickedKey(null)
    listRef.current?.scrollTo({ top: 0 })
  }

  const moveTo = (path: string | undefined) => {
    setWorkdir(path)
    setMoved(true)
    onWorkdir(path)
    type("")
  }

  const run = async (row: PaletteRow) => {
    if (busyKey) return
    if (row.kind === "workdir") return moveTo(row.workdir.path)
    if (row.kind === "session") {
      if (!row.isCurrent) actions.open(row.session)
      return onClose()
    }
    setBusyKey(row.key)
    await actions.create(row.skill, row.workdir)
    setBusyKey(null)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      followsKeys.current = true
      setPickedKey(stepRow(rows, selectedKey, event.key === "ArrowDown" ? 1 : -1))
    } else if (event.key === "Enter") {
      event.preventDefault()
      if (selected) void run(selected)
    } else if (event.key === "Backspace" && !query && workdir) {
      event.preventDefault()
      // A key held down to clear the text stops there.
      if (!event.repeat) moveTo(undefined)
    } else if (event.key === "Escape" && isPage) {
      event.preventDefault()
      type("")
    }
  }

  const isLoading = sessions === null
  const label = here ? `Find in ${here.name}` : "Find a session, a skill, or a workdir"
  const status = isLoading
    ? "Loading sessions"
    : rows.length > 0 || search.isSearching
      ? ""
      : query
        ? "Nothing matches"
        : "No sessions and no built skills yet. Ask your agent to build a skill into the dist directory."

  return (
    <section
      data-slot="palette-panel"
      onPointerDown={(event) => {
        // A click on a row keeps the keys in the field.
        if (event.button === 0 && !(event.target as HTMLElement).closest("input, a, button")) {
          event.preventDefault()
          inputRef.current?.focus({ preventScroll: true })
        }
      }}
      className="flex max-h-full min-h-0 w-full flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-popover"
    >
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border-subtle pr-2.5 pl-3.5">
        {workdir ? (
          <button
            type="button"
            tabIndex={-1}
            title={`${workdir}\nShow every workdir (Backspace)`}
            onClick={() => {
              moveTo(undefined)
              inputRef.current?.focus()
            }}
            className="flex max-w-[45%] min-w-0 shrink-0 cursor-pointer items-center gap-1.5 rounded-md bg-muted px-1.5 py-1 font-medium hover:bg-accent [&_svg]:size-3 [&_svg]:shrink-0"
          >
            <FolderIcon className="text-muted-foreground" />
            <span className="truncate">{here?.name ?? workdir.slice(workdir.lastIndexOf("/") + 1)}</span>
            {here?.branch && <span className="truncate font-normal text-muted-foreground">{here.branch}</span>}
            <XIcon className="text-muted-foreground" />
          </button>
        ) : (
          <SearchIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        )}
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={label}
          aria-expanded
          aria-autocomplete="list"
          aria-controls="palette-list"
          aria-activedescendant={selected ? rowId(selected.key) : undefined}
          data-slot={PALETTE_FIELD}
          placeholder={label}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => type(event.target.value)}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle-foreground"
        />
        <RouteLink to={{ kind: "audit" }} aria-label="Audit" title="Audit" className={ICON_LINK}>
          <ScrollTextIcon />
        </RouteLink>
        <RouteLink to={{ kind: "settings" }} aria-label="Settings" title="Settings" className={ICON_LINK}>
          <SettingsIcon />
        </RouteLink>
      </div>

      <div ref={listRef} id="palette-list" role="listbox" aria-label={label} className="min-h-0 overflow-y-auto overscroll-contain p-1.5">
        {sections.map((section) => {
          const headings = repoHeadings(section)

          return (
            <div key={section.id} role="group" aria-label={section.label} data-section={section.id} className="flex flex-col not-first:pt-1.5">
              <div aria-hidden className="flex items-baseline gap-2 px-2 py-1 text-xs text-muted-foreground">
                {section.label}
                {section.more > 0 && <span className="text-subtle-foreground">{section.more} more, type to find them</span>}
              </div>
              {section.rows.map((row) => (
                <div key={row.key} role="presentation">
                  {headings.has(row.key) && (
                    <div aria-hidden className="px-2 pt-1 pb-0.5 text-2xs text-subtle-foreground">
                      {headings.get(row.key)}
                    </div>
                  )}
                  <PaletteLine
                    row={row}
                    now={now}
                    isSelected={row.key === selectedKey}
                    isBusy={row.key === busyKey}
                    onSelect={() => setPickedKey(row.key)}
                    onRun={() => void run(row)}
                  />
                </div>
              ))}
            </div>
          )
        })}
        <p role="status" className={cn("px-2 py-1.5 text-muted-foreground", !status && "sr-only")}>
          {status}
        </p>
      </div>

      <footer className="flex h-8 shrink-0 items-center gap-3 border-t border-border-subtle px-3.5 text-xs text-muted-foreground">
        {selected && <Hint name="↵">{verbOf(selected)}</Hint>}
        <Hint name="↑↓">Move</Hint>
        {!query && workdir && <Hint name="⌫">Every workdir</Hint>}
        {!isPage && <Hint name="Esc">Close</Hint>}
      </footer>
    </section>
  )
}

/** Where the palette stands: its field keeps its place however long the list is. */
const STAGE = "top-[max(0.75rem,calc(50%-15rem))] max-h-[min(30rem,calc(100%-1.5rem))] w-[38rem] max-w-[calc(100%-1.5rem)]"

export function PaletteDialog(props: Omit<Parameters<typeof Palette>[0], "isPage">) {
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent
        data-slot="palette"
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          focusPaletteField()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          focusScreen()
        }}
        className={cn("flex translate-y-0 flex-col gap-0 bg-transparent p-0 ring-0 sm:max-w-[calc(100%-1.5rem)]", STAGE)}
      >
        <DialogTitle className="sr-only">Switch session</DialogTitle>
        <DialogDescription className="sr-only">Type to find a session, a skill, or a workdir</DialogDescription>
        <Palette {...props} isPage={false} />
      </DialogContent>
    </Dialog>
  )
}

export function PalettePage(props: Omit<Parameters<typeof Palette>[0], "isPage" | "onClose">) {
  useEffect(focusPaletteField, [])

  return (
    <main className="relative h-full">
      <h1 className="sr-only">Sessions</h1>
      <div className={cn("absolute left-1/2 flex -translate-x-1/2 flex-col", STAGE)}>
        <Palette {...props} isPage onClose={() => undefined} />
      </div>
    </main>
  )
}
