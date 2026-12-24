// The face of a folder: an icon that tells a git worktree apart, its name, and its git branch

import { FolderGit2Icon, FolderIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import type { ApiFolder } from "../../sdk/contracts/index.ts"
import { folderParts } from "../core/folders.ts"

export function FolderMark({ folder }: { readonly folder: ApiFolder }) {
  const Icon = folder.isWorktree ? FolderGit2Icon : FolderIcon

  return (
    <span aria-hidden data-slot="folder-mark" className="grid size-5 shrink-0 place-items-center text-muted-foreground">
      <Icon className="size-3.5" />
    </span>
  )
}

/** A folder's name, and its branch beside it. */
export function FolderName({ folder }: { readonly folder: ApiFolder }) {
  const { name, branch } = folderParts(folder)

  return (
    <>
      <span className="truncate">{name}</span>
      {branch && <BranchName branch={branch} className="truncate" />}
    </>
  )
}

/** A branch, set apart from names: small and quiet, with the prefix before the last `/` quieter still. */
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
