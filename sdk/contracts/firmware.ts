// What firmware is: what it says of itself, its view, its actions, its state, the host calls it can make, and what its screen reaches it through

import type { CallLabel, NamedCall } from "./calls.ts"
import type { HostErrorShape } from "./errors.ts"
import type { Birth } from "./save.ts"
import type { ToolSettingsSnapshot, ToolSettingsValues } from "./settings.ts"

/** Every call a baba can make to its host. */
export const HOST_CALL_NAMES = [
  "host.fs.read",
  "host.fs.write",
  "host.fs.watch",
  "host.exec",
  "host.net",
] as const

export type HostCallName = (typeof HOST_CALL_NAMES)[number]

/**
 * The file paths a baba may reach. No other host call needs its targets declared.
 */
export interface DeclaredPaths {
  readonly read?: readonly string[]
  readonly write?: readonly string[]
  readonly watch?: readonly string[]
}

/** What a firmware says of itself beside its form. */
export interface About {
  /** Lowercase letters, digits, and hyphens. It names the firmware and its page's address. */
  readonly name: string
  /** What a baba of it is for, and when to make one. */
  readonly description: string
  /** The author's own label. The voss names a version by the hash of the file. */
  readonly version?: string
  readonly paths?: DeclaredPaths
  /** Every host call it can make. It is a statement to check against: any other call still runs, marked as unnamed. */
  readonly calls?: readonly NamedCall[]
  /** The screen also has a page for settings. */
  readonly settings?: boolean
  /** The voss serves the page cross-origin isolated. */
  readonly coopCoep?: boolean
}

export type ToolSourceKind = "folder" | "global"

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

/**
 * One part of a view told in words for an agent. A later read sends a part again only when its words changed, so
 * `key` must stay the same while the part is about the same thing.
 */
export interface TextPart {
  readonly key: string
  readonly text: string
  /** Names of offered actions to list under this part. An action the view does not offer is left out. */
  readonly actions?: readonly string[]
}

/** What a baba shows for one route: what is true there and what can be done. */
export interface BabaView {
  readonly route: string
  readonly title: string
  readonly facts: Readonly<Record<string, unknown>>
  readonly actions: readonly ActionDescriptor[]
  readonly links?: readonly string[]
  /** The view told for an agent. The host sets it from the firmware's `text`. */
  readonly text?: readonly TextPart[]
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
  /** The names of the other babas of the voss. */
  readonly taken: readonly string[]
}

/** What boot finds: the body on disk and what the envelope says of it. */
export interface Found {
  /** The body's form by name and number, such as "canvas/1". "" when the state names none (it was written before forms existed). */
  readonly form: string
  /** The hash of the firmware version that last wrote the body, or "". */
  readonly version: string
  readonly body: unknown
}

export interface BabaFirmware {
  /** The form of the body this firmware writes, by name and number: "canvas/1". */
  readonly form: string
  /** What the firmware is and what it is for. Without a usable name and description it does not start. */
  readonly about: About
  view(route: string): BabaView | Promise<BabaView>
  /**
   * Optional. Tells a view in words for an agent: ordered parts, each with the actions that belong to it. It may only
   * say what the view holds. Without it an agent reads the facts and the actions as a listing.
   */
  text?(view: BabaView): readonly TextPart[] | Promise<readonly TextPart[]>
  act(action: string, payload?: unknown, context?: ActContext): ActResult | Promise<ActResult>
  /** The whole body, as JSON. */
  dump(): unknown | Promise<unknown>
  /**
   * Meets the body at the start of every run, before any view, act, or dump. `found` is null for a new baba: write the
   * first body. Throw to refuse. After boot the firmware only sees its own form.
   */
  boot(found: Found | null): void | Promise<void>
  /**
   * Optional. Gives a new baba its name and its avatar, a square SVG. Whatever is left out, taken, or unusable comes
   * from the voss's own rule. It runs once, before boot, without any state and without host calls.
   */
  birth?(input: BirthInput): Birth | Promise<Birth>
}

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

/** What a baba calls when it reaches for anything outside itself. */
export interface Host {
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

/** What the person set for the tool of a page. */
export interface ToolSettingsBridge {
  getSnapshot(): ToolSettingsSnapshot | null
  subscribe(listener: (snapshot: ToolSettingsSnapshot) => void): () => void
  refresh(): Promise<ToolSettingsSnapshot>
  /** Lays values over the ones that are set. A null drops its key. */
  patch(values: ToolSettingsValues): Promise<ToolSettingsSnapshot>
  /** Drops these keys, or all of them. */
  reset(keys?: readonly string[]): Promise<ToolSettingsSnapshot>
}

export interface ViewChange {
  readonly gen: number
  readonly view: BabaView
}

export interface ActAnswer {
  readonly gen: number
  readonly result: ActResult
  readonly view?: BabaView
}

export interface ViewAnswer {
  readonly gen: number
  readonly view: BabaView
}

/**
 * A page as a screen of its baba. The voss runs the firmware: the page asks for views, sends actions, and hears when the
 * view changes.
 */
export interface BabaScreen {
  readonly gen: number
  view(route?: string): Promise<ViewAnswer>
  act(action: string, payload?: unknown, route?: string): Promise<ActAnswer>
  subscribe(listener: (change: ViewChange) => void): () => void
}

/** What the voss sets on `window`, in a page of a baba and in the VM that runs its firmware. */
export interface BabaBootstrapEnv {
  readonly __BABA_ID?: string
  readonly __BABA_TOOL?: string
  /** Which page this is. Only a page has it. */
  readonly __BABA_PAGE?: "screen" | "settings"
  /** The WebSocket of the baba. Only a page has it. */
  readonly __BABA_RPC_URL?: string
  __baba?: BabaFirmware
  /** Only in the VM: a page makes no host calls. */
  __babaHost?: Host
  /** The page's connection to its baba. Only a page has it. */
  readonly __babaScreen?: BabaScreen
  __babaToolSettings?: ToolSettingsBridge
}
