// A folder as Studio lists it: its name, its git branch, and what counts as the path of one

import type { ApiFolder } from "../../sdk/contracts/index.ts"

function lastSegment(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path
}

/** The two parts of a folder's name: its own or that of the repository it is a checkout of, and the branch. Without git there is none. */
export function folderParts(folder: ApiFolder): { readonly name: string; readonly branch?: string } {
  if (folder.isWorktree && folder.repoRoot) {
    return { name: lastSegment(folder.repoRoot), branch: folder.branch || folder.name }
  }

  return { name: folder.displayPath === "~" ? "~" : folder.name, ...(folder.branch ? { branch: folder.branch } : {}) }
}

/** Names a folder in plain text. Only a worktree needs its branch to be told apart. */
export function folderLabel(folder: ApiFolder): string {
  const { name, branch } = folderParts(folder)

  return folder.isWorktree && branch ? `${name} / ${branch}` : name
}

/** The folder at a path. One the voss has not told of yet has only the name its path gives it. */
export function folderAt(folders: readonly ApiFolder[], path: string): ApiFolder {
  return folders.find((folder) => folder.path === path) ?? { name: lastSegment(path), path, displayPath: path }
}

/** Text that is a path rather than a search. */
export function isPathQuery(query: string): boolean {
  return /^(\/|~(\/|$))/.test(query.trim())
}
