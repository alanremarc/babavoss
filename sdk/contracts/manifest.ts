// Manifest schema and discovered skill metadata types for blueprint.json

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

export interface BlueprintManifest {
  readonly schemaVersion: 1
  readonly name: string
  readonly version: string
  readonly description: string
  readonly entry: string
  readonly ui?: string
  readonly settings?: boolean
  readonly dist: string
  readonly coopCoep?: boolean
  readonly paths?: DeclaredPaths
}

export type SkillSourceKind = "home" | "global"

export interface DiscoveredSkill {
  readonly name: string
  readonly dir: string
  readonly distDir: string
  readonly entryPath: string
  readonly uiPath?: string
  readonly manifest: BlueprintManifest
  readonly source: SkillSourceKind
  readonly bundleSha256: string
}
