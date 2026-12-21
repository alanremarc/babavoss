// Skill VM surface global contract, ViewSnapshot, ActResult, and host capability client types

import type { CallLabel } from "./calls.ts"
import type { SurfaceErrorShape } from "./errors.ts"
import type { ConfigLayer } from "./scope.ts"
import type { LayeredSkillSettingsSnapshot, SkillSettingsValues } from "./settings.ts"

export interface HandleParamHint {
  readonly type: string
  readonly required?: boolean
  readonly description?: string
}

export interface HandleDescriptor {
  readonly name: string
  readonly description: string
  readonly params?: Readonly<Record<string, HandleParamHint>>
}

export interface ViewSnapshot {
  readonly route: string
  readonly title: string
  readonly facts: Readonly<Record<string, unknown>>
  readonly handles: readonly HandleDescriptor[]
  readonly links?: readonly string[]
}

export interface ActSuccess {
  readonly ok: true
  readonly status?: 200
  readonly quiet?: boolean
  readonly route?: string
  readonly summary?: string
}

export interface ActRefusal {
  readonly ok: false
  readonly status: 422
  readonly reason: string
}

export type ActResult = ActSuccess | ActRefusal

export interface ActContext {
  readonly route?: string
}

export interface SurfaceGlobal {
  view(route: string): ViewSnapshot | Promise<ViewSnapshot>
  act(handle: string, payload?: unknown, context?: ActContext): ActResult | Promise<ActResult>
  dump(): unknown | Promise<unknown>
  load(snapshot: unknown): void | Promise<void>
}

export type SurfaceRuntime = SurfaceGlobal

export interface FsReadParams extends CallLabel {
  readonly path: string
  readonly encoding?: "utf8" | "base64"
  readonly listDir?: boolean
}

export interface FsReadResult {
  readonly path: string
  readonly content?: string
  readonly entries?: readonly string[]
}

export interface FsWriteParams extends CallLabel {
  readonly path: string
  readonly content?: string
  readonly encoding?: "utf8" | "base64"
  readonly remove?: boolean
}

export interface FsWriteResult {
  readonly path: string
  readonly bytesWritten?: number
  readonly removed?: boolean
}

export interface FsWatchParams extends CallLabel {
  readonly path: string
}

export interface FsWatchEvent {
  readonly watchId: string
  readonly path: string
  readonly eventType: "rename" | "change"
}

export interface ExecParams extends CallLabel {
  readonly command: string
  readonly args?: readonly string[]
  readonly cwd?: string
  readonly timeoutMs?: number
}

export interface ExecResult {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

export interface NetParams extends CallLabel {
  readonly url: string
  readonly method?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: string
}

export interface NetResult {
  readonly status: number
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
}

export interface HostCapabilityClient {
  readonly fs: {
    read(params: FsReadParams): Promise<FsReadResult>
    write(params: FsWriteParams): Promise<FsWriteResult>
    watch(params: FsWatchParams, onEvent?: (event: FsWatchEvent) => void): Promise<{ watchId: string; close(): Promise<void> }>
  }
  exec(params: ExecParams): Promise<ExecResult>
  net(params: NetParams): Promise<NetResult>
}

export interface SurfaceHostError extends Error {
  readonly shape: SurfaceErrorShape
}

export interface SkillSettingsBridge {
  getSnapshot(): LayeredSkillSettingsSnapshot | null
  subscribe(listener: (snapshot: LayeredSkillSettingsSnapshot) => void): () => void
  refresh(): Promise<LayeredSkillSettingsSnapshot>
  patch(layer: ConfigLayer, values: SkillSettingsValues): Promise<LayeredSkillSettingsSnapshot>
  reset(layer: ConfigLayer, keys?: readonly string[]): Promise<LayeredSkillSettingsSnapshot>
}

export interface SurfaceBootstrapEnv {
  readonly __SURFACE_HEADLESS?: boolean
  readonly __SURFACE_VIEW?: "ui" | "settings"
  readonly __SURFACE_RPC_URL?: string
  readonly __SURFACE_LAUNCH_TOKEN?: string
  readonly __SURFACE_SKILL?: string
  readonly __SURFACE_TASK_ID?: string
  readonly __SURFACE_SESSION?: string
  readonly __SURFACE_SKILL_SETTINGS?: LayeredSkillSettingsSnapshot | null
  __surface?: SurfaceGlobal
  __surfaceHost?: HostCapabilityClient
  __surfaceSkillSettings?: SkillSettingsBridge
}
