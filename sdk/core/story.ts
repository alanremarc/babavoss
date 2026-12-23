// The spec harness `story()`: a person and an agent operate one program, with mocked host calls

import { ERROR_CODES } from "../contracts/index.ts"
import type {
  CallLabel,
  DeclaredPaths,
  HostCallName,
  ExecParams,
  ExecResult,
  FsReadParams,
  FsReadResult,
  FsWatchEvent,
  FsWatchParams,
  FsWriteParams,
  FsWriteResult,
  Found,
  Host,
  NetParams,
  NetResult,
  HostErrorShape,
  BabaProgram,
  ViewDiff,
  ViewReadResult,
  BabaView,
} from "../contracts/index.ts"
import { isNamedCall } from "./calls.ts"
import { mockBlueprintState, type MockBlueprintState } from "./blueprint.ts"
import { checkGen, RouteCursorStore } from "./diff.ts"
import { cloneJson, withActions } from "./json.ts"
import { checkCall } from "./policy.ts"

export interface MockHostHandlers {
  readonly fsRead?: (params: FsReadParams) => FsReadResult | Promise<FsReadResult>
  readonly fsWrite?: (params: FsWriteParams) => FsWriteResult | Promise<FsWriteResult>
  readonly fsWatch?: (
    params: FsWatchParams,
    emit: (event: FsWatchEvent) => void,
  ) => (() => void | Promise<void>) | Promise<() => void | Promise<void>>
  readonly exec?: (params: ExecParams) => ExecResult | Promise<ExecResult>
  readonly net?: (params: NetParams) => NetResult | Promise<NetResult>
}

export interface RecordedCall {
  readonly method: HostCallName
  readonly params: unknown
  readonly allowed: boolean
  readonly reason?: string
}

export interface StoryOptions {
  readonly skill?: string
  readonly homeDir?: string
  readonly declaredPaths?: DeclaredPaths
  readonly create: (host: Host) => BabaProgram | Promise<BabaProgram>
  readonly host?: MockHostHandlers
  /** Blueprint state to share: give two stories the same `mockBlueprintState()` and they are babas of one home. */
  readonly blueprint?: MockBlueprintState
  /** What the program finds at its first boot. Without it the story begins with a new baba. */
  readonly found?: Found
}

export type StoryActOutcome =
  | { readonly ok: true; readonly status: 200; readonly gen: number; readonly quiet: boolean; readonly summary?: string; readonly route?: string }
  | { readonly ok: false; readonly status: 422; readonly gen: number; readonly reason: string }
  | { readonly ok: false; readonly status: 409; readonly expectedGen: number; readonly currentGen: number; readonly diff?: ViewDiff }

export interface StoryActor {
  readonly name: "agent" | "person"
  readonly gen: number
  view(route?: string, opts?: { full?: boolean }): Promise<{ readonly gen: number; readonly view: BabaView; readonly read: ViewReadResult }>
  act(action: string, payload?: unknown, opts?: { gen?: number; route?: string }): Promise<StoryActOutcome>
}

export interface StoryHarness {
  readonly agent: StoryActor
  readonly person: StoryActor
  readonly calls: readonly RecordedCall[]
  /** The calls so far that `about.calls` does not name. The voss runs them too, and marks them in the log. */
  readonly unnamedCalls: readonly RecordedCall[]
  readonly gen: number
  /** The state as it was saved after the last accepted action that was not quiet. */
  readonly saved: unknown
  dump(): Promise<unknown>
  /** Ends this run and starts the next: a fresh program boots with `found`, or as a new baba. One that refuses changes nothing. */
  boot(found: Found | null): Promise<void>
  roundTrip(route?: string): Promise<{ readonly before: BabaView; readonly after: BabaView; readonly identical: boolean }>
}

export class MockHostError extends Error {
  readonly shape: HostErrorShape

  constructor(shape: HostErrorShape) {
    super(shape.message)
    this.name = "MockHostError"
    this.shape = shape
  }
}

function createMockHost(
  options: StoryOptions,
  calls: RecordedCall[],
  blueprint: MockBlueprintState,
): Host {
  const skill = options.skill ?? "story-skill"
  const homeDir = options.homeDir ?? "/home"
  const declared = options.declaredPaths
  const handlers = options.host ?? {}
  let watchSeq = 0

  function enforce(
    call: HostCallName,
    extra: { targetPath?: string; command?: string; netUrl?: string },
    params: unknown,
  ): void {
    const verdict = checkCall({
      skill,
      call,
      homeDir,
      declared,
      ...(extra.targetPath !== undefined ? { targetPath: extra.targetPath, canonicalTargetPath: extra.targetPath } : {}),
      ...(extra.command !== undefined ? { command: extra.command } : {}),
      ...(extra.netUrl !== undefined ? { netUrl: extra.netUrl } : {}),
    })

    if (!verdict.allowed) {
      calls.push({ method: call, params, allowed: false, reason: verdict.reason })
      throw new MockHostError({ code: verdict.code, message: verdict.reason })
    }

    calls.push({ method: call, params, allowed: true })
  }

  return {
    fs: {
      async read(params: FsReadParams): Promise<FsReadResult> {
        enforce("host.fs.read", { targetPath: params.path }, params)
        if (!handlers.fsRead) {
          throw new MockHostError({ code: ERROR_CODES.E_NOT_FOUND, message: `no mock fsRead handler for ${params.path}` })
        }

        return handlers.fsRead(params)
      },

      async write(params: FsWriteParams): Promise<FsWriteResult> {
        enforce("host.fs.write", { targetPath: params.path }, params)
        if (!handlers.fsWrite) {
          return { path: params.path, bytesWritten: params.content?.length ?? 0, ...(params.remove ? { removed: true } : {}) }
        }

        return handlers.fsWrite(params)
      },

      async watch(params: FsWatchParams, onEvent?: (event: FsWatchEvent) => void): Promise<{ watchId: string; close(): Promise<void> }> {
        enforce("host.fs.watch", { targetPath: params.path }, params)
        watchSeq += 1
        const watchId = `watch-${watchSeq}`
        const closer = handlers.fsWatch
          ? await handlers.fsWatch(params, (event) => onEvent?.(event))
          : undefined

        return {
          watchId,
          async close(): Promise<void> {
            await closer?.()
          },
        }
      },
    },

    async exec(params: ExecParams): Promise<ExecResult> {
      enforce("host.exec", { command: params.command }, params)
      if (!handlers.exec) {
        throw new MockHostError({ code: ERROR_CODES.E_NOT_FOUND, message: `no mock exec handler for ${params.command}` })
      }

      return handlers.exec(params)
    },

    async net(params: NetParams): Promise<NetResult> {
      enforce("host.net", { netUrl: params.url }, params)
      if (!handlers.net) {
        throw new MockHostError({ code: ERROR_CODES.E_NOT_FOUND, message: `no mock net handler for ${params.url}` })
      }

      return handlers.net(params)
    },

    blueprint: blueprint.client((method, params) => enforce(method, {}, params)),
  }
}

export async function story(options: StoryOptions): Promise<StoryHarness> {
  const calls: RecordedCall[] = []
  const host = createMockHost(options, calls, options.blueprint ?? mockBlueprintState())
  const start = async (found: Found | null): Promise<BabaProgram> => {
    const fresh = await options.create(host)
    await fresh.boot(cloneJson(found))

    return fresh
  }
  let program = await start(options.found ?? null)
  let currentGen = 0
  let saved: unknown = options.found ? cloneJson(options.found.body) : undefined

  const show = async (route: string): Promise<BabaView> => {
    const view = withActions(await program.view(route))

    return program.text ? { ...view, text: await program.text(view) } : view
  }
  const cursors = new RouteCursorStore()
  const skillName = options.skill ?? "story-skill"

  function makeActor(name: "agent" | "person"): StoryActor {
    return {
      name,
      get gen(): number {
        return currentGen
      },

      async view(route = "/", opts?: { full?: boolean }) {
        const view = await show(route)
        const read = cursors.read(`${name}:${skillName}`, view, currentGen, opts?.full ?? false)

        return { gen: currentGen, view, read }
      },

      async act(action: string, payload?: unknown, opts?: { gen?: number; route?: string }): Promise<StoryActOutcome> {
        if (opts?.gen !== undefined) {
          const check = checkGen(opts.gen, currentGen)

          if (!check.ok) {
            const latestView = await show(opts.route ?? "/")
            const diff = cursors.diffAgainstCursor(`${name}:${skillName}`, latestView)

            return {
              ok: false,
              status: 409,
              expectedGen: check.expectedGen,
              currentGen: check.currentGen,
              ...(diff ? { diff } : {}),
            }
          }
        }

        const result = await program.act(action, payload, opts?.route ? { route: opts.route } : undefined)

        if (!result.ok) {
          return {
            ok: false,
            status: 422,
            gen: currentGen,
            reason: result.reason,
          }
        }

        const quiet = result.quiet ?? false

        if (!quiet) {
          currentGen += 1
          saved = cloneJson(await program.dump())
        }

        return {
          ok: true,
          status: 200,
          gen: currentGen,
          quiet,
          ...(result.summary !== undefined ? { summary: result.summary } : {}),
          ...(result.route !== undefined ? { route: result.route } : {}),
        }
      },
    }
  }

  const agent = makeActor("agent")
  const person = makeActor("person")

  return {
    agent,
    person,
    calls,
    get unnamedCalls(): readonly RecordedCall[] {
      return calls.filter(({ method, params }) => !isNamedCall(program.about.calls, method, (params as CallLabel).label))
    },
    get gen(): number {
      return currentGen
    },
    get saved(): unknown {
      return saved
    },
    async dump(): Promise<unknown> {
      return cloneJson(await program.dump())
    },
    async boot(found: Found | null): Promise<void> {
      program = await start(found)
    },
    async roundTrip(route = "/"): Promise<{ readonly before: BabaView; readonly after: BabaView; readonly identical: boolean }> {
      const before = await show(route)
      const dumped = cloneJson(await program.dump())
      program = await start({ form: program.form, version: "", body: dumped })
      const after = await show(route)
      const identical = JSON.stringify(before) === JSON.stringify(after)

      return { before, after, identical }
    },
  }
}
