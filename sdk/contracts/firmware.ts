// What a firmware says of itself, and the names of the host calls

/** Every call a baba can make to its host. */
export const HOST_CALL_NAMES = [
  "host.fs.read",
  "host.fs.write",
  "host.fs.watch",
  "host.exec",
  "host.net",
  "host.blueprint.read",
  "host.blueprint.write",
  "host.blueprint.watch",
] as const

export type HostCallName = (typeof HOST_CALL_NAMES)[number]

/**
 * The file paths a baba may reach. Every other host call needs no declaration: it is labelled, recorded, and controlled
 * instead.
 */
export interface DeclaredPaths {
  readonly read?: readonly string[]
  readonly write?: readonly string[]
  readonly watch?: readonly string[]
}

/** What a firmware says of itself beside its form. */
export interface About {
  /** Lowercase letters, digits, and hyphens. It names the blueprint, its home state, and its page's address. */
  readonly name: string
  /** What a baba of it is for, and when to make one. */
  readonly description: string
  /** The author's own label. The voss names a version by the hash of the file. */
  readonly version?: string
  readonly paths?: DeclaredPaths
  /** The screen also has a page for settings. */
  readonly settings?: boolean
  /** The voss serves the page cross-origin isolated. */
  readonly coopCoep?: boolean
}

export type SkillSourceKind = "home" | "global"
