// Hexagonal port interfaces for runtime, capabilities, storage, audit, permissions, and discovery

import type { AuditEvent } from "./audit.ts"
import type { CapabilityName, DiscoveredSkill } from "./manifest.ts"
import type { PermissionGrant, PermissionStoreData } from "./permissions.ts"
import type { SaveEnvelope } from "./save.ts"
import type { FsWatchEvent } from "./surface.ts"

export interface HeadlessLaunchSpec {
  readonly session: string
  readonly skill: DiscoveredSkill
  readonly pageUrl: string
  readonly rpcUrl: string
  readonly launchToken: string
  readonly entryBundleCode?: string
}

export interface HeadlessInstance {
  readonly id: string
  readonly backend: string
  stop(): Promise<void>
}

export interface HeadlessRuntime {
  readonly name: string
  isAvailable(): Promise<boolean>
  launch(spec: HeadlessLaunchSpec): Promise<HeadlessInstance>
}

export interface HostSyscallContext {
  readonly session: string
  readonly skill: DiscoveredSkill
  readonly workspaceRoot: string
  readonly emitWatchEvent?: (event: FsWatchEvent) => void
}

export interface HostCapabilities {
  execute(
    method: CapabilityName,
    params: unknown,
    ctx: HostSyscallContext,
  ): Promise<unknown>
  closeWatches?(session: string, skill: string): Promise<void>
}

export interface SaveStore {
  load(session: string, skill: string): Promise<SaveEnvelope | null>
  save(envelope: SaveEnvelope): Promise<void>
  listSessions(): Promise<readonly string[]>
}

export interface AuditLog {
  append(event: AuditEvent): Promise<void>
  read(session: string): Promise<readonly AuditEvent[]>
}

export interface PermissionStore {
  load(): Promise<PermissionStoreData>
  save(data: PermissionStoreData): Promise<void>
  getGrant(skill: string): Promise<PermissionGrant | null>
  setGrant(skill: string, grant: PermissionGrant): Promise<void>
  revokeGrant(skill: string): Promise<void>
}

export interface SkillRegistry {
  discover(projectDir: string): Promise<readonly DiscoveredSkill[]>
  find(projectDir: string, skillName: string): Promise<DiscoveredSkill | null>
}
