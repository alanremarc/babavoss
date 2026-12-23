// The face of a home: the letters of its name with a badge for a git worktree, its name, and its branch

import { GitBranchIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import { homeMonogram, hueOf, type Place, placeParts } from "../core/homes.ts"

/**
 * The avatar of a home: the letters of its name. A git worktree wears its repository's letters and a badge in a colour
 * of its branch, so two worktrees of one repository are told apart at a glance.
 */
export function HomeMark({ place, round = false, className }: { readonly place: Place; readonly round?: boolean; readonly className?: string }) {
  const { name, branch } = placeParts(place)

  return (
    <span aria-hidden data-slot="home-mark" className="relative grid size-5 shrink-0">
      <span
        aria-hidden
        className={cn(
          "inline-flex shrink-0 items-center justify-center bg-foreground/[0.08] font-semibold tracking-tight text-foreground uppercase select-none size-5 text-[8.5px]",
          round ? "rounded-full" : "rounded-[5px]",
          className,
        )}
      >
        {homeMonogram(name)}
      </span>
      {branch && (
        <span
          data-slot="branch-badge"
          className="absolute -right-[3px] -bottom-[3px] grid size-[10px] place-items-center rounded-full text-black/75 ring-[1.5px] ring-popover"
          style={{ background: `hsl(${hueOf(branch)} 58% 62%)` }}
        >
          <GitBranchIcon strokeWidth={3} style={{ width: 7, height: 7 }} />
        </span>
      )}
    </span>
  )
}

/** A home's name, and for a git worktree its branch beside it. */
export function HomeName({ place }: { readonly place: Place }) {
  const { name, branch } = placeParts(place)

  return (
    <>
      <span className="truncate">{name}</span>
      {branch && <BranchName branch={branch} className="truncate" />}
    </>
  )
}

/** A git worktree's branch, set apart from names: small and quiet, with the prefix before the last `/` quieter still. */
export function BranchName({
  branch,
  className,
}: {
  readonly branch: string
  readonly className?: string
}) {
  const cut = branch.lastIndexOf("/") + 1

  return (
    <span data-slot="branch-name" className={cn("text-meta font-normal text-muted-foreground", className)}>
      {cut > 0 && <span className="opacity-60">{branch.slice(0, cut)}</span>}
      {branch.slice(cut)}
    </span>
  )
}
