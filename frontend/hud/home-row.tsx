// One line of the voss's sheet: a home with the babas awake in it, a folder that can become one, or a way to find more

import type { ReactNode } from "react"
import { ChevronRightIcon, Loader2Icon } from "lucide-react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary, ApiHomeSummary } from "../../sdk/contracts/index.ts"
import { babaHint } from "../core/babas.ts"
import { homePath, pathOfUrl, type Place, placeParts } from "../core/homes.ts"
import { isModified } from "../core/keys.ts"
import { BabaAvatar } from "../parts/baba-face.tsx"
import { BranchName, HomeMark } from "../parts/home-face.tsx"
import { BabaMenuElsewhere } from "./baba-menu.tsx"
import { Menu, type MenuOf } from "./menu.tsx"
import { HIGHLIGHT, MARK, SHEET_ROW } from "./sheet.tsx"

/** A home shows this many of its awake babas, and counts the rest. */
const PILLS = 5

/** One line of the sheet. Whatever it stands for, a click and Enter do the same thing. */
export interface Row {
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

/** The home this browser tab shows. Going to it, or to one of its babas, needs no new page. */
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

export function PlaceName({ place, nested }: { readonly place: Place; readonly nested: boolean }) {
  const { name, branch } = placeParts(place)

  return (
    <>
      {!nested && <span className="font-medium">{name}</span>}
      {branch && <BranchName branch={branch} className={cn("text-body text-foreground/80", !nested && "ml-2")} />}
    </>
  )
}

/** The avatar of a home. One that is not in the list yet is drawn in outline. */
export function placeMark(place: Place, listed: boolean): ReactNode {
  return <HomeMark place={place} className={cn(!listed && "bg-transparent text-muted-foreground ring-1 ring-border ring-inset")} />
}

/** The babas awake in one home. Each opens with one click, from any home, and has its menu here too. */
function AwakePills({ babas, own }: { readonly babas: readonly ApiBabaSummary[]; readonly own?: OwnHome | undefined }) {
  const shown = babas.slice(0, PILLS)

  return (
    <span data-slot="home-awake" className="flex shrink-0 items-center gap-1 pr-1.5">
      {shown.map((baba) => (
        <Menu key={baba.babaId} side="bottom" menu={own ? own.babaMenu(baba) : () => <BabaMenuElsewhere baba={baba} />} className="flex">
          <a
            href={pathOfUrl(baba.studioUrl)}
            tabIndex={-1}
            title={babaHint(baba)}
            aria-label={babaHint(baba)}
            data-baba-id={baba.babaId}
            onClick={(e) => {
              if (own && !isModified(e)) {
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

export function SheetRow({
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
            if (isOwn && !isModified(e)) {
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
