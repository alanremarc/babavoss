// Skill VM program global contract, ViewSnapshot, ActResult, and host capability client types

import type { CallLabel } from "./calls.ts"
import type { HostErrorShape } from "./errors.ts"
import type { ConfigLayer } from "./scope.ts"
import type { LayeredSkillSettingsSnapshot, SkillSettingsValues } from "./settings.ts"

export interface ActionParam {
  readonly type: string
  readonly required?: boolean
  readonly description?: string
}

export interface ActionDescriptor {
  readonly name: string
  readonly description: string
  readonly params?: Readonly<Record<string, ActionParam>>
}

export interface ViewSnapshot {
  readonly route: string
  readonly title: string
  readonly facts: Readonly<Record<string, unknown>>
  readonly actions: readonly ActionDescriptor[]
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

export interface BabaProgram {
  view(route: string): ViewSnapshot | Promise<ViewSnapshot>
  act(action: string, payload?: unknown, context?: ActContext): ActResult | Promise<ActResult>
  dump(): unknown | Promise<unknown>
  load(snapshot: unknown): void | Promise<void>
}

export type BabaRuntime = BabaProgram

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

export interface HostError extends Error {
  readonly shape: HostErrorShape
}

export interface SkillSettingsBridge {
  getSnapshot(): LayeredSkillSettingsSnapshot | null
  subscribe(listener: (snapshot: LayeredSkillSettingsSnapshot) => void): () => void
  refresh(): Promise<LayeredSkillSettingsSnapshot>
  patch(layer: ConfigLayer, values: SkillSettingsValues): Promise<LayeredSkillSettingsSnapshot>
  reset(layer: ConfigLayer, keys?: readonly string[]): Promise<LayeredSkillSettingsSnapshot>
}

export interface BabaBootstrapEnv {
  readonly __BABA_HEADLESS?: boolean
  readonly __BABA_VIEW?: "ui" | "settings"
  readonly __BABA_RPC_URL?: string
  readonly __BABA_LAUNCH_TOKEN?: string
  readonly __BABA_SKILL?: string
  readonly __BABA_ID?: string
  readonly __BABA_SESSION?: string
  readonly __BABA_SKILL_SETTINGS?: LayeredSkillSettingsSnapshot | null
  __baba?: BabaProgram
  __babaHost?: HostCapabilityClient
  __babaSkillSettings?: SkillSettingsBridge
}
