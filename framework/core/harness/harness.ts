// A harness's adapter, the only code that knows the harness, with two faces. Set up: installs and withdraws baba's
// skill file in the harness's project folder (plus Codex's optional sandbox network config). Run: a session of an agent
// started in a project, with a home of its own, spoken to, and its stream read as the framework's own events.

export type Tokens = { input: number; cache_write: number; cache_read: number; output: number }
/** The API request a chunk of the agent's came from, and the tokens it was given; left out where a harness does not say. */
export type Request = { id: string; context: number }
/** What a session began with, as the harness reports it: what reaches the agent besides the project's own. */
export type Loaded = { model: string; cwd: string; tools: string[]; skills: string[]; plugins: string[]; mcp: string[]; commands: string[] }

/** A session's stream, normalised across harnesses. */
export type HarnessEvent =
  | { kind: "started"; session: string; loaded: Loaded }
  | { kind: "injected"; event: string; text: string; error?: boolean }
  | { kind: "hook"; event: string }
  | { kind: "message"; text: string }
  | { kind: "call"; id: string; tool: string; input: string; word: boolean; request?: Request }
  | { kind: "result"; id: string; text: string; error?: boolean }
  | { kind: "reply"; text: string; request?: Request }
  | { kind: "thinking"; text: string; request?: Request }
  | { kind: "turn"; ok: boolean; text: string; tokens: Tokens; total: number; ms: number; calls: number }
  | { kind: "ended"; code: number | null; stderr: string }

export type Start = {
  /** The project the session works in, its directory. */
  project: string
  /** The session's home, made one by `home` first: what the harness writes of the session lands there. */
  home: string
  /** The session's id. */
  session: string
  model: string
  /** What the session may spend at most, in US dollars. */
  budget?: number
}

/** A running session: a message starts a turn or waits for the one running; `stop` interrupts a turn; `end` ends the process. */
export interface Session {
  events: AsyncIterable<HarnessEvent>
  say(text: string): void
  stop(): void
  end(): Promise<void>
}

export interface Harness {
  /** The harness's name, as its section of a project's configuration knows it. */
  name: string
  /** Makes `home` a home the harness can run in, its login reached from the person's by a link and never a copy. */
  home(home: string): string
  /** Takes back from `home` what `home` linked there, and what the harness kept there of the session and the account. */
  release(home: string): void
  start(options: Start): Session
}

export const NONE: Tokens = { input: 0, cache_write: 0, cache_read: 0, output: 0 }

/** What a set-up face did: the paths it wrote or removed, relative to the project, and a line to say to the person. */
export type SetUp = { paths: string[]; said?: string }
/** What another enabled adapter shares and keeps when this one is withdrawn: its skill folder. */
export type Keep = { skill?: boolean }

export interface Adapter<O extends Record<string, unknown> = Record<string, unknown>> {
  /** The harness's name: its section of .baba/baba.config.ts, and what `baba init` is given to set it up. */
  name: string
  /** What the person calls it, as Claude Code. */
  title: string
  /** Where its skill baba is in a project, a folder from the project's directory. */
  skill: string
  /** Optional extra project files this adapter manages (e.g. Codex's sandbox config), relative to the project. */
  files?: readonly string[]
  /** Default adapter options when not specified in configuration. */
  defaults: O
  /** Writes into `project` what makes the harness aware of its surfaces (its skill file), and only what differs. */
  provision(project: string, options: O): SetUp
  /** Whether the project has Baba's skill provisioned for this harness. */
  installed(project: string): boolean
  /** Removes from `project` what `provision` wrote there, leaving what `keep` says another enabled harness still uses. */
  withdraw(project: string, keep?: Keep): SetUp
  /** The harness, run; left out where the adapter cannot run it. */
  run?: () => Harness
}
