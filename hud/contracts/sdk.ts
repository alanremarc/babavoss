// Browser contract shared by the SDK, the player bridge and authored React babas.
import type { Consequence } from "./tools.ts"

export type Frame = Readonly<Record<string, string | readonly string[] | undefined>>
export type Patch = Record<string, string | readonly string[] | null>
export interface Description {
  title: string
  attention?: readonly { key: string; reason: string; url: string }[]
}
export interface BrowserSDK {
  ready: Promise<void>
  frame: {
    current(): Frame
    subscribe(listener: () => void): () => void
    update(patch: Patch, options?: { replace?: boolean }): Promise<void>
    /** The complete address of this view with fields changed, to give to somebody. It opens nothing. */
    url(patch?: Patch): string
  }
  hud: { describe(value: Description, frame?: Frame): Promise<boolean>; dirty(value: boolean): Promise<void> }
  /** Opens another baba, or a page of another site in a new tab after a click. */
  open(url: string): Promise<void>
  /** The package of this document, with the version of its tools and what they lead to, by group and method. */
  skill?: { name: string; version: string; consequences: Record<string, Consequence> | null }
  invoke<T>(name: string, input: unknown, version: string): Promise<T>
  /**
   * A JSON document that an agent keeps for a thread, or null until it does. A baba that belongs to one thread reads
   * that one. Read it with useResource to follow changes.
   */
  state(name: string, thread?: string): Promise<unknown>
  host: { read<T>(name: string, input?: unknown): Promise<T>; write<T>(name: string, input: unknown): Promise<T> }
  storage: { get<T>(name: string): Promise<T | null>; set(name: string, value: unknown): Promise<void> }
}
declare global {
  interface Window {
    voss: BrowserSDK
  }
}
