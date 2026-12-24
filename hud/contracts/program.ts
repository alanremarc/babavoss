// Program wire contracts: what a program declares, its view, its actions, and the diff between two views

export const HOST_CALL_NAMES = ["host.fs.read", "host.fs.write", "host.fs.watch", "host.exec", "host.net"] as const

export type HostCallName = (typeof HOST_CALL_NAMES)[number]

export function isHostCallName(value: unknown): value is HostCallName {
  return (HOST_CALL_NAMES as readonly unknown[]).includes(value)
}

/** Globs relative to the session workdir. They confine `host.fs` only. */
export interface DeclaredPaths {
  readonly read?: readonly string[]
  readonly write?: readonly string[]
  readonly watch?: readonly string[]
}

export interface HostCallDecl {
  readonly call: HostCallName
  readonly label: string
  /** Keeps args, paths, and URL queries out of the audit log. */
  readonly sensitive?: boolean
}

export interface ProgramAbout {
  /** Skill slug matching `$BABAVOSS_DIST/<skill>/`. */
  readonly name: string
  readonly description: string
  readonly source?: string
  readonly version?: string
  readonly paths?: DeclaredPaths
  readonly calls?: readonly HostCallDecl[]
}

export interface ActionParam {
  readonly type: string
  readonly required?: boolean
  readonly description?: string
}

export interface ActionSpec {
  readonly name: string
  readonly description: string
  readonly params?: Readonly<Record<string, ActionParam>>
}

export interface TextPart {
  /** Stable while the part is about the same thing: diffs match parts by key. */
  readonly key: string
  readonly text: string
  /** Names of offered actions listed under this part. */
  readonly actions?: readonly string[]
}

export interface SessionView {
  readonly route: string
  readonly title: string
  readonly facts: Readonly<Record<string, unknown>>
  readonly actions: readonly ActionSpec[]
  readonly links?: readonly string[]
  /** Set by the host when the program projects its view with `text(view)`. */
  readonly text?: readonly TextPart[]
}

export interface ActSuccess {
  readonly ok: true
  readonly status?: 200
  readonly summary?: string
  readonly route?: string
}

export interface ActRefusal {
  readonly ok: false
  readonly status: 422
  readonly reason: string
}

export type ActResult = ActSuccess | ActRefusal

/** What changed on one route between two gens. An absent field did not change. */
export interface ViewDiff {
  readonly fromGen: number
  readonly toGen: number
  readonly route: string
  /** The new title. */
  readonly titleChanged?: string
  readonly addedFacts?: Readonly<Record<string, unknown>>
  /** New values by fact key. */
  readonly changedFacts?: Readonly<Record<string, unknown>>
  readonly removedFacts?: readonly string[]
  /** Added or changed parts, each one whole. */
  readonly changedParts?: readonly TextPart[]
  /** Keys of removed parts. */
  readonly removedParts?: readonly string[]
  readonly actions?: readonly ActionSpec[]
}
