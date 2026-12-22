// What a program is: its view, its actions, its state, and the host calls it can make

import type { CallLabel } from "./calls.ts"
import type { HostErrorShape } from "./errors.ts"
import type { Birth, BlueprintState } from "./save.ts"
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

/** What a baba shows for one route. */
export interface BabaView {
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

export interface BirthInput {
  /** Follows from the baba's id. The same input must give the same answer. */
  readonly seed: string
  /** The names of the other babas in the home. */
  readonly taken: readonly string[]
}

export interface BabaProgram {
  view(route: string): BabaView | Promise<BabaView>
  act(action: string, payload?: unknown, context?: ActContext): ActResult | Promise<ActResult>
  dump(): unknown | Promise<unknown>
  load(snapshot: unknown): void | Promise<void>
  /**
   * Optional. Gives a new baba its name and its avatar, a square SVG. Whatever is left out, taken, or unusable comes
   * from the host's own rule. It runs once, before the baba lives, without any state and without the host.
   */
  birth?(input: BirthInput): Birth | Promise<Birth>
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
  /** Set for blueprint state: the version the file has now. */
  readonly version?: string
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

/**
 * The state this skill shares between all its babas in one home. It lies in `.baba/blueprints/<skill>.json`, where git
 * tracks it. A skill needs no declaration to use it.
 */
export interface HostBlueprintClient {
  /** `state` is null and `version` is empty while nothing was written yet. */
  read<T = unknown>(): Promise<BlueprintState<T>>
  /** Replaces the whole state. Fails with `E_STALE` when `version` is not the current one: read again, then write. */
  write(next: { readonly state: unknown; readonly version: string }): Promise<{ readonly version: string }>
  /** Reports every new version, whether this baba, another one, or git wrote it. Start it before the first read. */
  watch(onChange: (change: { readonly version: string }) => void): Promise<{ close(): Promise<void> }>
}

export interface HostCapabilityClient {
  readonly fs: {
    read(params: FsReadParams): Promise<FsReadResult>
    write(params: FsWriteParams): Promise<FsWriteResult>
    watch(params: FsWatchParams, onEvent?: (event: FsWatchEvent) => void): Promise<{ watchId: string; close(): Promise<void> }>
  }
  exec(params: ExecParams): Promise<ExecResult>
  net(params: NetParams): Promise<NetResult>
  readonly blueprint: HostBlueprintClient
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
