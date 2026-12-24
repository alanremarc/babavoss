// What a skill's program and screen find on `window`: the types `babavoss types` emits, global once this file is included

/** Every call a program can make to its host. */
type HostCallName = "host.fs.read" | "host.fs.write" | "host.fs.watch" | "host.exec" | "host.net"

/**
 * Globs of the files a program may reach, relative to the session's workdir. A glob without wildcards covers what it
 * names and everything below it. A path that no glob covers fails with E_NOT_DECLARED.
 */
interface DeclaredPaths {
  readonly read?: readonly string[]
  readonly write?: readonly string[]
  readonly watch?: readonly string[]
}

/** A host call the program can make. A call that is not declared still runs, and the audit marks it as unnamed. */
interface HostCallDecl {
  readonly call: HostCallName
  /** One line of at most 80 characters that says what the call does. The call passes the same label. */
  readonly label: string
  /** Keeps arguments, paths, and URL queries out of the audit. */
  readonly sensitive?: boolean
}

interface BabavossAbout {
  /** The skill's name: lowercase letters and digits, with single hyphens between words. */
  readonly name: string
  /** One line that says what a session of it is for. */
  readonly description: string
  /** Where the skill comes from, such as "github:owner/repo/skills/canvas". */
  readonly source?: string
  readonly version?: string
  readonly paths?: DeclaredPaths
  readonly calls?: readonly HostCallDecl[]
}

/** The saved state a program boots from. */
interface BabavossFound {
  /** One of the program's `schemas`. */
  readonly schema: string
  /** The SHA-1 of the program.js that wrote the state. */
  readonly hash: string
  readonly state: unknown
}

interface ActionParam {
  /** What to pass, in words or as a type, such as "string" or "number". */
  readonly type: string
  readonly required?: boolean
  readonly description?: string
}

interface ActionSpec {
  readonly name: string
  readonly description: string
  readonly params?: Readonly<Record<string, ActionParam>>
}

/** One part of a view told in words. An agent reads a part again only when it changed. */
interface TextPart {
  /** Stays the same while the part is about the same thing. */
  readonly key: string
  readonly text: string
  /** Names of offered actions to list under this part. A name the view does not offer is left out. */
  readonly actions?: readonly string[]
}

/** What a session shows for one route: what is true there, and what can be done now. */
interface SessionView {
  readonly route: string
  readonly title: string
  readonly facts: Readonly<Record<string, unknown>>
  /** Only the actions that can succeed now. */
  readonly actions: readonly ActionSpec[]
  /** Other routes to go to from here. */
  readonly links?: readonly string[]
  /** Set by the daemon from the program's `text`. */
  readonly text?: readonly TextPart[]
}

/** Done, and saved before the caller hears of it, or refused, with nothing changed and every gap named in `reason`. */
type ActResult =
  | { readonly ok: true, readonly status?: 200, readonly summary?: string, readonly route?: string }
  | { readonly ok: false, readonly status: 422, readonly reason: string }

interface ActContext {
  /** The route the caller is at. */
  readonly route?: string
}

/** What program.js sets on `window.__babavossProgram` when it loads. Loading does no I/O and uses no randomness. */
interface BabavossProgram {
  /** The schemas it can boot, the newest last. It writes the last one. */
  readonly schemas: readonly [string, ...string[]]
  readonly about: BabavossAbout
  /** Starts from saved state, or from null in a new or reset session. A throw leaves the saved state as it is. */
  boot(found: BabavossFound | null): void | Promise<void>
  /** Changes nothing. */
  view(route: string): SessionView | Promise<SessionView>
  /** Tells a view in words. Without it an agent reads the facts and actions. */
  text?(view: SessionView): readonly TextPart[] | Promise<readonly TextPart[]>
  act(action: string, payload?: unknown, context?: ActContext): ActResult | Promise<ActResult>
  /** The whole state as JSON, in the newest schema. */
  dump(): unknown | Promise<unknown>
}

interface HostCallLabel {
  /** The label of the declared call that this is. */
  readonly label?: string
}

interface FsReadParams extends HostCallLabel {
  readonly path: string
  readonly encoding?: "utf8" | "base64"
  /** Lists a directory instead of reading a file. */
  readonly listDir?: boolean
}

interface FsReadResult {
  readonly path: string
  /** Set for a file. */
  readonly content?: string
  /** Set for a directory. */
  readonly entries?: readonly string[]
}

interface FsWriteParams extends HostCallLabel {
  readonly path: string
  readonly content?: string
  readonly encoding?: "utf8" | "base64"
  /** Deletes the file instead of writing it. */
  readonly remove?: boolean
}

interface FsWriteResult {
  readonly path: string
  readonly bytesWritten?: number
  readonly removed?: boolean
}

interface FsWatchParams extends HostCallLabel {
  readonly path: string
}

interface FsWatchResult {
  readonly watchId: string
}

interface FsWatchEvent {
  readonly watchId: string
  readonly path: string
  readonly eventType: "change" | "rename"
}

interface ExecParams extends HostCallLabel {
  /** One executable. No shell reads it. */
  readonly command: string
  readonly args?: readonly string[]
  readonly cwd?: string
  readonly timeoutMs?: number
}

interface ExecResult {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

interface NetParams extends HostCallLabel {
  readonly url: string
  readonly method?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: string
}

interface NetResult {
  readonly status: number
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
}

/** The program's only way to the machine. A call that fails rejects. */
interface BabavossHost {
  readonly fs: {
    read(params: FsReadParams): Promise<FsReadResult>
    write(params: FsWriteParams): Promise<FsWriteResult>
    /** After each event the daemon asks for the view again. The watch ends with the VM. */
    watch(params: FsWatchParams, onEvent?: (event: FsWatchEvent) => void): Promise<FsWatchResult>
  }
  exec(params: ExecParams): Promise<ExecResult>
  net(params: NetParams): Promise<NetResult>
}

interface ScreenView {
  readonly gen: number
  readonly view: SessionView
}

interface ScreenActAnswer {
  readonly gen: number
  readonly result: ActResult
  readonly view?: SessionView
}

/** The screen's only way to its session. */
interface BabavossScreen {
  /** The newest gen this screen has heard of. */
  readonly gen: number
  view(route?: string): Promise<ScreenView>
  act(action: string, payload?: unknown, context?: ActContext): Promise<ScreenActAnswer>
  /** Calls the listener on every change of the view, and returns what ends that. */
  subscribe(listener: (change: ScreenView) => void): () => void
}

interface Window {
  __babavossProgram?: BabavossProgram
  /** Only in the VM: a screen makes no host calls. */
  readonly __babavossHost?: BabavossHost
  /** Only in a screen. */
  readonly __babavossScreen?: BabavossScreen
}

declare var window: Window & typeof globalThis
