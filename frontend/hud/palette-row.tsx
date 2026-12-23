// One row of the palette: the face of what it stands for, what is true of it now, and the way into its menu

import type { ReactNode } from "react"
import { ChevronRightIcon, FileCodeIcon, FolderPlusIcon, Loader2Icon } from "lucide-react"
import { cn } from "babavoss/ui"
import { babaAbout, babaHint, babaName, changedAt, changeOf, isAwake, statusOf } from "../core/babas.ts"
import { timeAgo } from "../core/figures.ts"
import { homePath, pathOfUrl, placeParts, type Place } from "../core/homes.ts"
import { isModified } from "../core/keys.ts"
import type { PaletteRow } from "../core/palette.ts"
import { BabaAvatar } from "../parts/baba-face.tsx"
import { BranchName, HomeMark } from "../parts/home-face.tsx"
import { BlueprintAvatar } from "../parts/skill-face.tsx"
import { VossMark } from "../parts/voss-face.tsx"
import { Menu, MenuDots, type MenuOf } from "./menu.tsx"
import { MARK, ROW } from "./row.ts"

const NOTE = "shrink-0 text-meta text-muted-foreground tabular-nums"
/** The column of marks is as wide as the widest of them, the pill of a baba. */
const FACE = "flex h-5 w-10 shrink-0 items-center"

/** What this tab knows of a row beyond what the row says. */
export interface RowState {
  readonly selected: boolean
  /** On its way. */
  readonly busy: boolean
  /** The baba this tab shows, under the palette. */
  readonly inView: boolean
  readonly unread: boolean
  /** Something was typed, so a baba says its name too: the name can be what was found. */
  readonly named: boolean
  readonly now: number
  /** Every home is listed already, so the row of the voss leads to its menu. */
  readonly atVoss: boolean
}

/** A home as a row names it. Right under its repository, a worktree is named by its branch alone. */
function PlaceName({ place, nested }: { readonly place: Place; readonly nested: boolean }) {
  const { name, branch } = placeParts(place)

  return (
    <span className="flex min-w-0 items-baseline gap-2">
      {!(nested && branch) && <span className="truncate font-medium">{name}</span>}
      {branch && <BranchName branch={branch} className={cn("truncate", nested && "text-body text-foreground/85")} />}
    </span>
  )
}

interface Face {
  readonly mark: ReactNode
  readonly name: ReactNode
  readonly note?: ReactNode
  /** Said to whoever cannot see the row. */
  readonly label: string
  readonly title?: string
  /** A link of its own, for a click that asks for another tab. */
  readonly href?: string
}

function faceOf(row: PaletteRow, state: RowState): Face {
  switch (row.kind) {
    case "baba": {
      const { baba } = row
      const awake = isAwake(baba) || Boolean(baba.runsElsewhere)
      const at = changedAt(baba)

      return {
        mark: <BabaAvatar baba={baba} muted={!awake} className="h-5" />,
        name: (
          <>
            <span className={cn("min-w-0 truncate", !awake && "text-muted-foreground")}>{babaAbout(baba)}</span>
            {state.named && baba.name && <span className={cn(NOTE, "max-w-40 truncate")}>{baba.name}</span>}
          </>
        ),
        note: (
          <>
            {baba.updateFailed ? (
              <span className="shrink-0 text-meta text-warning">Runs its old code</span>
            ) : (
              baba.runsElsewhere && <span className={NOTE}>In another voss</span>
            )}
            {state.unread && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />}
            {row.from && <span className={cn(NOTE, "max-w-40 truncate")}>{row.from}</span>}
            {state.inView ? (
              <span className={NOTE}>in view</span>
            ) : (
              <time dateTime={at} className={cn(NOTE, "min-w-7 text-right")}>
                {timeAgo(at, state.now)}
              </time>
            )}
          </>
        ),
        label: [
          `${babaName(baba)}, ${babaAbout(baba)}, ${state.inView ? "in view" : statusOf(baba)}`,
          row.from ? `in ${row.from}` : "",
          changeOf(baba),
          baba.updateFailed ? "Runs its old code" : "",
          state.unread ? "Changed since you saw it" : "",
        ]
          .filter(Boolean)
          .join(". "),
        title: babaHint(baba),
        href: pathOfUrl(baba.studioUrl),
      }
    }
    case "firmware": {
      const { entry } = row

      return {
        mark: <BlueprintAvatar src={entry.avatar} className="h-5" />,
        name: (
          <>
            <span className="shrink-0 font-medium">{entry.skill}</span>
            <span className="min-w-0 truncate text-meta text-muted-foreground">{entry.description}</span>
          </>
        ),
        note: (
          <>
            {row.from && <span className={cn(NOTE, "max-w-40 truncate")}>{row.from}</span>}
            {state.named && <span className={NOTE}>{entry.opensBabas ? "New baba" : "Skill"}</span>}
          </>
        ),
        label: entry.opensBabas ? `New ${entry.skill} baba${row.from ? ` in ${row.from}` : ""}` : `The ${entry.skill} skill`,
        title: entry.description,
      }
    }
    case "home": {
      const { home, running } = row
      const { name, branch } = placeParts(home)

      return {
        mark: <HomeMark place={home} />,
        name: <PlaceName place={home} nested={Boolean(row.depth)} />,
        note: !home.exists ? (
          <span className="shrink-0 text-meta text-warning">Folder missing</span>
        ) : (
          running > 0 && <span className={NOTE}>{running} running</span>
        ),
        label: [`Home ${name}`, branch ? `on ${branch}` : "", home.exists ? `${running} running` : "its folder is missing"].filter(Boolean).join(", "),
        title: home.displayPath ?? home.path,
        href: homePath(home.slug),
      }
    }
    case "worktree": {
      const { name, branch } = placeParts(row.worktree)

      return {
        mark: <HomeMark place={row.worktree} className="bg-transparent text-muted-foreground ring-1 ring-border ring-inset" />,
        name: <PlaceName place={row.worktree} nested={false} />,
        note: <span className={NOTE}>not opened yet</span>,
        label: `Open ${[name, branch].filter(Boolean).join(" on ")} as a home`,
        title: row.worktree.displayPath,
      }
    }
    case "folder":
      return {
        mark: <FolderPlusIcon aria-hidden className="mx-[3px] size-3.5 text-muted-foreground" />,
        name: (
          <>
            <span className="shrink-0">Open as a home</span>
            <span className="min-w-0 truncate text-muted-foreground">{row.place.displayPath}</span>
          </>
        ),
        label: `Open ${row.place.displayPath} as a home`,
      }
    case "file":
      return {
        mark: <FileCodeIcon aria-hidden className="mx-[3px] size-3.5 text-muted-foreground" />,
        name: (
          <>
            <span className="shrink-0 font-medium">{row.place.name}</span>
            <span className="min-w-0 truncate text-meta text-muted-foreground">{row.place.description}</span>
          </>
        ),
        note: <span className={NOTE}>New baba{row.from && ` in ${row.from}`}</span>,
        label: `New ${row.place.name} baba${row.from ? ` in ${row.from}` : ""} from this file. ${row.place.description ?? ""}`,
        title: row.place.description,
      }
    case "voss":
      return {
        mark: (
          <span className="text-muted-foreground">
            <VossMark />
          </span>
        ),
        name: <span className="truncate">{state.atVoss ? "Settings and audit of this voss" : "Every home"}</span>,
        label: state.atVoss ? "The menu of this voss" : "Every home of this voss",
      }
  }
}

export const rowId = (key: string): string => `palette-${key}`

export function PaletteLine({
  row,
  state,
  menu,
  vossName,
  onSelect,
  onRun,
  onEnter,
}: {
  readonly row: PaletteRow
  readonly state: RowState
  /** The menu of the object the row stands for. A place that is no home yet has none. */
  readonly menu: MenuOf | null
  readonly vossName: string
  readonly onSelect: () => void
  readonly onRun: () => void
  /** Goes into the home. */
  readonly onEnter?: (() => void) | undefined
}) {
  const face = faceOf(row, state)
  const content = (
    <>
      <span className={FACE}>
        {state.busy ? (
          <span className={MARK}>
            <Loader2Icon aria-hidden className="size-3.5 animate-spin text-muted-foreground" />
          </span>
        ) : (
          face.mark
        )}
      </span>
      {row.kind === "voss" && <span className="shrink-0 font-medium">{vossName}</span>}
      <span className={cn("flex min-w-0 flex-1 items-baseline gap-2", row.kind === "voss" && "text-meta text-muted-foreground")}>{face.name}</span>
      {face.note}
    </>
  )
  const inner = { tabIndex: -1, "data-run": "", title: face.title || undefined, className: ROW } as const
  const line = {
    id: rowId(row.key),
    role: "option",
    "aria-selected": state.selected,
    "aria-label": face.label,
    "aria-busy": state.busy || undefined,
    "aria-current": state.inView || undefined,
    "data-slot": "palette-row",
    "data-kind": row.kind,
    "data-key": row.key,
    // The pointer selects only when it moves, so that a list scrolled by the keys does not take the selection away.
    onPointerMove: () => {
      if (!state.selected) {
        onSelect()
      }
    },
    style: row.depth ? { paddingLeft: `${row.depth * 1.25}rem` } : undefined,
    className: cn(
      "group/line flex scroll-my-1.5 items-center rounded-[7px] text-foreground data-menu-open:bg-foreground/[0.07]",
      state.selected && "bg-selection/16 data-menu-open:bg-selection/16 dark:bg-selection/28 dark:data-menu-open:bg-selection/28",
    ),
  } as const
  const quiet = cn("opacity-0 group-hover/line:opacity-100 group-data-menu-open/line:opacity-100 pointer-coarse:opacity-100", state.selected && "opacity-100")
  const inside = (
    <>
      {face.href ? (
        <a
          {...inner}
          href={face.href}
          onClick={(e) => {
            if (!isModified(e)) {
              e.preventDefault()
              onRun()
            }
          }}
        >
          {content}
        </a>
      ) : (
        <button {...inner} type="button" onClick={onRun}>
          {content}
        </button>
      )}
      {onEnter && (
        <button
          type="button"
          tabIndex={-1}
          data-enter=""
          aria-label="Look inside"
          title="Look inside (Tab)"
          onClick={onEnter}
          className={cn("grid h-8 w-6 shrink-0 cursor-pointer place-items-center rounded-[7px] text-muted-foreground hover:text-foreground", quiet)}
        >
          <ChevronRightIcon aria-hidden className="size-3.5" />
        </button>
      )}
      {menu && <MenuDots label={`The menu of ${face.label}`} className={cn("w-7", quiet)} />}
      {!menu && <span aria-hidden className="w-7 shrink-0" />}
    </>
  )

  return menu ? (
    <Menu menu={menu} side="bottom" {...line}>
      {inside}
    </Menu>
  ) : (
    <div {...line}>{inside}</div>
  )
}
