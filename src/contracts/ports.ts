// Hexagonal port interfaces for runtime, capabilities, storage, audit, permissions, and discovery

import type { AuditEvent } from "./audit.ts"
import type { CapabilityName, DiscoveredSkill } from "./manifest.ts"
import type { PermissionGrant, PermissionStoreData } from "./permissions.ts"
import type { ProjectRecord, ServiceStatus } from "./rpc.ts"
import type { SaveEnvelope } from "./save.ts"
import type { StudioSettings, StudioSettingsPatch } from "./settings.ts"
import type { FsWatchEvent } from "./surface.ts"

export interface HeadlessLaunchSpec {
  readonly pageId: string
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
  readonly pageId: string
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
  closeWatches?(pageId: string): Promise<void>
}

export interface SaveStore {
  load(pageId: string): Promise<SaveEnvelope | null>
  save(envelope: SaveEnvelope): Promise<void>
  list(): Promise<readonly SaveEnvelope[]>
  remove?(pageId: string): Promise<void>
}

export interface AuditLog {
  append(event: AuditEvent): Promise<void>
  read(pageId?: string): Promise<readonly AuditEvent[]>
}

export interface PermissionStore {
  load(): Promise<PermissionStoreData>
  save(data: PermissionStoreData): Promise<void>
  getGrant(skill: string): Promise<PermissionGrant | null>
  setGrant(skill: string, grant: PermissionGrant): Promise<void>
  revokeGrant(skill: string): Promise<void>
  loadLayer?(layer: "user" | "project" | "local", projectDir?: string): Promise<PermissionStoreData>
  setLayerGrant?(layer: "user" | "project" | "local", skill: string, grant: PermissionGrant, projectDir?: string): Promise<void>
  deleteLayerGrant?(layer: "user" | "project" | "local", skill: string, projectDir?: string): Promise<void>
  layerFiles?(projectDir?: string): { readonly user: string; readonly project?: string; readonly local?: string }
}

export interface SettingsStore {
  load(): Promise<StudioSettings>
  save(settings: StudioSettings): Promise<void>
  patch(patch: StudioSettingsPatch): Promise<StudioSettings>
  loadLayer?(layer: "user" | "project" | "local", projectDir?: string): Promise<StudioSettingsPatch>
  patchLayer?(layer: "user" | "project" | "local", patch: StudioSettingsPatch, projectDir?: string): Promise<StudioSettingsPatch>
  resetLayer?(layer: "user" | "project" | "local", keys?: readonly string[], projectDir?: string): Promise<StudioSettingsPatch>
  layerFiles?(projectDir?: string): { readonly user: string; readonly project?: string; readonly local?: string }
}

export interface SkillRegistry {
  discover(projectDir: string): Promise<readonly DiscoveredSkill[]>
  find(projectDir: string, skillName: string): Promise<DiscoveredSkill | null>
}

export interface ProjectStore {
  list(): Promise<readonly ProjectRecord[]>
  getBySlug(slug: string): Promise<ProjectRecord | null>
  getByPath(projectDir: string): Promise<ProjectRecord | null>
  touch(projectDir: string, name?: string): Promise<ProjectRecord>
  remove(slug: string): Promise<boolean>
}

export interface HostServiceManager {
  inspect(): Promise<ServiceStatus>
  install(): Promise<{ readonly unitFile: string; readonly service: ServiceStatus }>
  remove(): Promise<{ readonly unitFile?: string; readonly service: ServiceStatus }>
  restart?(): Promise<void>
}
