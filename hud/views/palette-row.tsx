// One row of the palette: a session to open, a skill to start one from, or a workdir to look into

import { BoxIcon, FolderIcon, GitBranchIcon, Loader2Icon } from "lucide-react"
import type { ReactNode } from "react"
import { timeAgo } from "../core/format.ts"
import { isSelectable } from "../core/palette.ts"
import type { PaletteRow } from "../core/palette.ts"
import { Badge } from "../ui/badge.tsx"
import { cn } from "../ui/cn.ts"
import { Avatar, StatusDot } from "./marks.tsx"

const NOTE = "shrink-0 text-xs text-muted-foreground tabular-nums"

interface Face {
  readonly mark: ReactNode
  readonly name: string
  readonly about: string
  readonly notes: ReactNode
  readonly title?: string
}

function faceOf(row: PaletteRow, now: number): Face {
  switch (row.kind) {
    case "session": {
      const { session } = row

      return {
        mark: <Avatar src={session.avatarUrl} fallback={<StatusDot status={session.status} />} />,
        name: session.name,
        about: session.title || session.skill,
        notes: (
          <>
            {session.status === "error" && <Badge variant="destructive">error</Badge>}
            {row.from && <span className={cn(NOTE, "max-w-36 truncate")}>{row.from}</span>}
            <span className={cn(NOTE, "min-w-8 text-right")}>{row.isCurrent ? "in view" : timeAgo(session.updatedAt, now)}</span>
          </>
        ),
        title: session.error,
      }
    }
    case "skill":
      return {
        mark: <Avatar src={row.skill.avatarUrl} fallback={<BoxIcon />} />,
        name: row.skill.name,
        about: row.skill.broken ?? row.skill.description,
        notes: row.skill.broken ? <Badge variant="destructive">broken</Badge> : <span className={NOTE}>New session</span>,
        title: row.skill.broken ?? row.skill.description,
      }
    case "workdir":
      return {
        mark: <Avatar src={undefined} fallback={row.workdir.isWorktree ? <GitBranchIcon /> : <FolderIcon />} />,
        name: row.workdir.name,
        about: row.workdir.displayPath,
        notes: (
          <>
            {row.activeSessions > 0 && <span className={NOTE}>{row.activeSessions} active</span>}
            {row.workdir.branch && (
              <Badge variant="outline" className="max-w-48">
                <span className="truncate">{row.workdir.branch}</span>
              </Badge>
            )}
          </>
        ),
        title: row.workdir.path,
      }
  }
}

export const rowId = (key: string): string => `palette-${key}`

export function PaletteLine({
  row,
  now,
  isSelected,
  isBusy,
  onSelect,
  onRun,
}: {
  readonly row: PaletteRow
  readonly now: number
  readonly isSelected: boolean
  readonly isBusy: boolean
  readonly onSelect: () => void
  readonly onRun: () => void
}) {
  const face = faceOf(row, now)
  const isDisabled = !isSelectable(row)

  return (
    <div
      id={rowId(row.key)}
      role="option"
      aria-selected={isSelected}
      aria-disabled={isDisabled || undefined}
      aria-busy={isBusy || undefined}
      data-slot="palette-row"
      data-kind={row.kind}
      title={face.title}
      // Only a pointer that moves selects, so that a list scrolled by the keys keeps its selection.
      onPointerMove={() => !isDisabled && !isSelected && onSelect()}
      onClick={() => !isDisabled && onRun()}
      className={cn(
        "flex h-8 scroll-my-1.5 items-center gap-2 rounded-lg px-2",
        isDisabled ? "opacity-60" : "cursor-pointer",
        isSelected && "bg-selection/16 dark:bg-selection/28",
      )}
    >
      {isBusy ? <Loader2Icon aria-hidden className="size-4 shrink-0 animate-spin text-muted-foreground" /> : face.mark}
      <span className="max-w-[50%] shrink-0 truncate font-medium">{face.name}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{face.about}</span>
      {face.notes}
    </div>
  )
}
