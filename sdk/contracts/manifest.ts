// Manifest schema and discovered skill metadata types for blueprint.json

export const CAPABILITY_NAMES = [
  "host.fs.read",
  "host.fs.write",
  "host.fs.watch",
  "host.exec",
  "host.net",
  "host.blueprint.read",
  "host.blueprint.write",
  "host.blueprint.watch",
] as const

export type CapabilityName = (typeof CAPABILITY_NAMES)[number]

export interface FsCapabilityScope {
  readonly paths: readonly string[]
}

// The file paths a baba may reach. Every other host call needs no declaration: it is labelled, recorded, and
// controlled instead.
export interface CapabilityDeclarations {
  readonly "host.fs.read"?: FsCapabilityScope
  readonly "host.fs.write"?: FsCapabilityScope
  readonly "host.fs.watch"?: FsCapabilityScope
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
  readonly capabilities?: CapabilityDeclarations
}

export type SkillSourceKind = "home" | "global"

export type SkillBundleMode = "packed" | "dev"

export interface DiscoveredSkill {
  readonly name: string
  readonly dir: string
  readonly distDir: string
  readonly entryPath: string
  readonly uiPath?: string
  readonly manifest: BlueprintManifest
  readonly source: SkillSourceKind
  readonly mode: SkillBundleMode
  readonly bundleSha256: string
}
