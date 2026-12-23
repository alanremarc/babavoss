// Home monogram, its avatar, and the quiet look of a git worktree's branch

import { cn } from "babavoss/ui"

export function homeMonogram(name: string): string {
  const cleaned = name.trim()
  const tokens = cleaned
    .split(/[\s\-_/.()[\]]+/)
    .map((t) => t.replace(/[^A-Za-z0-9]/g, ""))
    .filter(Boolean)

  if (tokens.length >= 2) {
    return `${tokens[0]![0]!}${tokens[1]![0]!}`.toUpperCase()
  }

  const single = tokens[0] ?? cleaned
  const camelMatch = /^[a-z0-9]+([A-Z])/.exec(single)

  if (camelMatch) {
    return `${single[0]!}${camelMatch[1]!}`.toUpperCase()
  }

  return single.slice(0, 2).toUpperCase()
}

export function HomeAvatar({ name, className }: { readonly name: string; readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] bg-foreground/[0.08] text-[8px] leading-none font-semibold tracking-tight text-foreground uppercase select-none",
        className,
      )}
    >
      {homeMonogram(name)}
    </span>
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
