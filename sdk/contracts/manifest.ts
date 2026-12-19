// Manifest schema and discovered skill metadata types for surface.json

export const CAPABILITY_NAMES = [
  "host.fs.read",
  "host.fs.write",
  "host.fs.watch",
  "host.exec",
  "host.net",
] as const

export type CapabilityName = (typeof CAPABILITY_NAMES)[number]

export interface FsCapabilityScope {
  readonly paths: readonly string[]
}

export interface ExecCapabilityScope {
  readonly commands: readonly string[]
  readonly cwd?: readonly string[]
}

export interface NetCapabilityScope {
  readonly hosts: readonly string[]
}

export interface CapabilityDeclarations {
  readonly "host.fs.read"?: FsCapabilityScope
  readonly "host.fs.write"?: FsCapabilityScope
  readonly "host.fs.watch"?: FsCapabilityScope
  readonly "host.exec"?: ExecCapabilityScope
  readonly "host.net"?: NetCapabilityScope
}

export interface SurfaceManifest {
  readonly schemaVersion: 1
  readonly name: string
  readonly version: string
  readonly description: string
  readonly icon?: string
  readonly entry: string
  readonly ui?: string
  readonly settings?: boolean
  readonly dist: string
  readonly coopCoep?: boolean
  readonly capabilities?: CapabilityDeclarations
}

export type SkillSourceKind = "project" | "global"

export type SkillBundleMode = "packed" | "dev"

export interface DiscoveredSkill {
  readonly name: string
  readonly dir: string
  readonly distDir: string
  readonly entryPath: string
  readonly uiPath?: string
  readonly manifest: SurfaceManifest
  readonly source: SkillSourceKind
  readonly mode: SkillBundleMode
  readonly bundleSha256: string
}
