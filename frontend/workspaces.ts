// Pure workspace rules: the URL segment that names one, how it is labelled, and the picker's rows

import type { ApiProjectSummary } from "../sdk/contracts/index.ts"

/** The address of a place inside a workspace. Places start with "/", and "/" is its skills page. */
export function workspacePath(slug: string, place = "/"): string {
  return `/${encodeURIComponent(slug)}${place === "/" ? "" : place}`
}

/** The reverse of `workspacePath`: what the shell sees, with the workspace segment removed. */
export function placeOf(slug: string, url: string): string {
  const base = workspacePath(slug)
  const rest = url.startsWith(base) ? url.slice(base.length) : ""

  return rest.startsWith("/") && rest.length > 1 ? rest : "/"
}

function lastSegment(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path
}

/** The two parts of a workspace's name: what it is a copy of, and for a git worktree the branch it is on. */
export function placeParts(project: ApiProjectSummary): { readonly name: string; readonly branch?: string } {
  if (project.isWorktree && project.repoRoot) {
    return { name: lastSegment(project.repoRoot), branch: project.branch || project.name }
  }

  return { name: project.displayPath === "~" ? "home" : project.name }
}

/** Names a workspace in plain text, on its own, without the surrounding list a worktree would need to make sense. */
export function placeLabel(project: ApiProjectSummary): string {
  const { name, branch } = placeParts(project)

  return branch ? `${name} / ${branch}` : name
}

export interface WorkspaceRow {
  readonly project: ApiProjectSummary
  readonly label: string
  /** A git worktree listed under the repository it belongs to. */
  readonly nested: boolean
}

/**
 * Rows of the picker, in the order given, with each worktree under its repository.
 * A query keeps only the rows that match every word, so the first row is always a match.
 */
export function workspaceRows(projects: readonly ApiProjectSummary[], query = ""): readonly WorkspaceRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (project: ApiProjectSummary): boolean => {
    const text = `${placeLabel(project)} ${project.name} ${project.displayPath ?? project.path}`.toLowerCase()

    return words.every((word) => text.includes(word))
  }
  const repos = new Map(projects.filter((p) => !p.isWorktree).map((p) => [p.path, p]))
  const repoOf = (project: ApiProjectSummary): ApiProjectSummary | undefined =>
    project.isWorktree && project.repoRoot ? repos.get(project.repoRoot) : undefined

  return projects
    .filter((p) => !repoOf(p))
    .flatMap((top) => {
      const topShown = matches(top)
      const worktrees = projects.filter((p) => repoOf(p) === top && matches(p))

      return [
        ...(topShown ? [{ project: top, label: placeLabel(top), nested: false }] : []),
        ...worktrees.map((project) => ({
          project,
          label: topShown ? project.branch || project.name : placeLabel(project),
          nested: topShown,
        })),
      ]
    })
}
