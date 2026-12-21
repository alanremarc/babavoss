// Pure launcher logic: which programs exist where, what a launch continues, tile slots, and search ranking

import type { ApiProjectSummary, ApiTaskSummary, LaunchPin } from "../sdk/contracts/index.ts"

export const TILE_SLOTS = 6

/** One program in one workspace: everything needed to start a task. */
export interface LaunchTarget {
  readonly skill: string
  readonly project: ApiProjectSummary
  readonly uses: number
}

export interface LauncherRow {
  readonly project: ApiProjectSummary
  readonly programs: readonly LaunchTarget[]
}

export interface LauncherCatalog {
  /** Workspaces with programs of their own. */
  readonly rows: readonly LauncherRow[]
  /** Programs every workspace can run, so these are the only ones that need a "where". */
  readonly shared: ReadonlyArray<{ readonly skill: string; readonly places: readonly LaunchTarget[] }>
  /** Workspaces with nothing of their own to list. */
  readonly rest: readonly ApiProjectSummary[]
  readonly targets: readonly LaunchTarget[]
}

export function targetKey(skill: string, projectDir: string): string {
  return `${skill}\n${projectDir}`
}

export function keyOf(target: LaunchTarget): string {
  return targetKey(target.skill, target.project.path)
}

function lastSegment(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path
}

/** Names a workspace on its own, without the surrounding list a worktree would need to make sense. */
export function placeLabel(project: ApiProjectSummary): string {
  if (project.isWorktree && project.repoRoot) {
    return `${lastSegment(project.repoRoot)} / ${project.branch || project.name}`
  }

  return project.displayPath === "~" ? "home" : project.name
}

export function buildCatalog(projects: readonly ApiProjectSummary[]): LauncherCatalog {
  const byName = <T,>(name: (item: T) => string) => (a: T, b: T) => name(a).localeCompare(name(b))
  const sorted = [...projects].sort(byName(placeLabel))
  const sharedNames = new Set(
    projects.flatMap((p) => p.programs.filter((prog) => prog.source === "global").map((prog) => prog.name)),
  )
  const programsByPath = new Map(projects.map((p) => [p.path, new Set(p.programs.map((prog) => prog.name))]))
  const targets = sorted.flatMap((project) =>
    project.programs.map((prog) => ({ skill: prog.name, project, uses: prog.uses })).sort(byName((t) => t.skill)),
  )

  const rows: LauncherRow[] = []
  const rest: ApiProjectSummary[] = []
  for (const project of sorted) {
    // A worktree repeats its repository's programs; those stay one click in the main checkout and reachable by search.
    const parent = project.isWorktree && project.repoRoot ? programsByPath.get(project.repoRoot) : undefined
    const programs = targets.filter(
      (t) => t.project === project && !sharedNames.has(t.skill) && !parent?.has(t.skill),
    )
    if (programs.length > 0) {
      rows.push({ project, programs })
    } else {
      rest.push(project)
    }
  }

  const shared = [...sharedNames]
    .sort((a, b) => a.localeCompare(b))
    .map((skill) => ({ skill, places: targets.filter((t) => t.skill === skill) }))

  return { rows, shared, rest, targets }
}

/** The task a launch continues: the one of this program and workspace that changed last. */
export function latestTasks(tasks: readonly ApiTaskSummary[]): ReadonlyMap<string, ApiTaskSummary> {
  const latest = new Map<string, ApiTaskSummary>()
  for (const task of tasks) {
    const key = targetKey(task.skill, task.projectDir)
    const known = latest.get(key)
    if (!known || task.updatedAt > known.updatedAt) {
      latest.set(key, task)
    }
  }

  return latest
}

/** Pins whose workspace or program is gone are skipped here but stay saved, so they return with it. */
export function pinnedTargets(
  targets: readonly LaunchTarget[],
  pins: readonly LaunchPin[],
): readonly LaunchTarget[] {
  const byKey = new Map(targets.map((t) => [keyOf(t), t]))

  return pins.flatMap((pin) => byKey.get(targetKey(pin.skill, pin.projectDir)) ?? [])
}

/** Fills the slots pins leave empty with the most used programs. Ones already on screen keep their place. */
export function suggestTargets(
  targets: readonly LaunchTarget[],
  pinned: readonly LaunchTarget[],
  shownKeys: readonly string[],
): readonly LaunchTarget[] {
  const pinnedKeys = new Set(pinned.map(keyOf))
  const used = targets
    .filter((t) => t.uses > 0 && !pinnedKeys.has(keyOf(t)))
    .sort((a, b) => b.uses - a.uses)
  const kept = shownKeys.flatMap((key) => used.find((t) => keyOf(t) === key) ?? [])
  const added = used.filter((t) => !shownKeys.includes(keyOf(t)))

  return [...kept, ...added].slice(0, Math.max(0, TILE_SLOTS - pinned.length))
}

export function togglePin(pins: readonly LaunchPin[], target: LaunchTarget): readonly LaunchPin[] {
  const key = keyOf(target)
  const without = pins.filter((pin) => targetKey(pin.skill, pin.projectDir) !== key)

  return without.length < pins.length ? without : [...pins, { skill: target.skill, projectDir: target.project.path }]
}

/** Every word must match the program or its workspace; a program that starts with the first word wins, then pins, then use. */
export function searchTargets(
  targets: readonly LaunchTarget[],
  query: string,
  pins: readonly LaunchPin[],
): readonly LaunchTarget[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const first = words[0]
  if (!first) {
    return []
  }
  const pinnedKeys = new Set(pins.map((pin) => targetKey(pin.skill, pin.projectDir)))
  const rank = (t: LaunchTarget): readonly number[] => [
    t.skill.toLowerCase() === first ? 0 : t.skill.toLowerCase().startsWith(first) ? 1 : 2,
    pinnedKeys.has(keyOf(t)) ? 0 : 1,
    -t.uses,
  ]

  return targets
    .filter((t) => {
      const text = `${t.skill} ${placeLabel(t.project)}`.toLowerCase()

      return words.every((word) => text.includes(word))
    })
    .map((target) => ({ target, rank: rank(target) }))
    .sort((a, b) => a.rank[0]! - b.rank[0]! || a.rank[1]! - b.rank[1]! || a.rank[2]! - b.rank[2]!)
    .slice(0, 8)
    .map(({ target }) => target)
}
