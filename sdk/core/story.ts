// Pure defineBlueprint authoring helper and black-box story() test harness

import { ERROR_CODES } from "../contracts/index.ts"
import type {
  ActContext,
  ActResult,
  CapabilityDeclarations,
  CapabilityName,
  ExecParams,
  ExecResult,
  FsReadParams,
  FsReadResult,
  FsWatchEvent,
  FsWatchParams,
  FsWriteParams,
  FsWriteResult,
  HostCapabilityClient,
  NetParams,
  NetResult,
  HostErrorShape,
  BabaProgram,
  ViewDiff,
  ViewReadResult,
  BabaView,
  ShownView,
  SurfaceGlobal,
} from "../contracts/index.ts"
import { mockBlueprintState, type MockBlueprintState } from "./blueprint.ts"
import { checkGen, RouteCursorStore } from "./diff.ts"
import { withActions } from "./legacy.ts"
import { evaluateCapability } from "./policy.ts"

export interface BlueprintSpec<TState> {
  readonly initial: () => TState
  readonly view: (state: Readonly<TState>, route: string) => BabaView | Promise<BabaView>
  readonly act: (
    state: TState,
    action: string,
    payload: unknown,
    context?: ActContext,
  ) => ActResult | Promise<ActResult>
  readonly load?: (snapshot: unknown) => TState
  /** The blueprint's own rule for the name and the avatar of a new baba. */
  readonly birth?: BabaProgram["birth"]
  readonly enforceOfferedActions?: boolean
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function defineBlueprint<TState>(spec: BlueprintSpec<TState>): BabaProgram {
  let state = spec.initial()

  return {
    async view(route: string): Promise<BabaView> {
      const normalizedRoute = route.startsWith("/") ? route : `/${route}`

      return spec.view(state, normalizedRoute)
    },

    async act(action: string, payload?: unknown, context?: ActContext): Promise<ActResult> {
      if (spec.enforceOfferedActions) {
        const currentView = await spec.view(state, context?.route ?? "/")
        const offered = currentView.actions.some((h) => h.name === action)

        if (!offered) {
          return { ok: false, status: 422, reason: `action "${action}" is not offered in current state` }
        }
      }

      const backup = cloneJson(state)
      const result = await spec.act(state, action, payload, context)

      if (!result.ok) {
        state = backup
      }

      return result
    },

    dump(): unknown {
      return cloneJson(state)
    },

    load(snapshot: unknown): void {
      if (spec.load) {
        state = spec.load(cloneJson(snapshot))
      } else {
        state = cloneJson(snapshot as TState)
      }
    },

    ...(spec.birth ? { birth: spec.birth } : {}),
  }
}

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

export interface RecordedSyscall {
  readonly method: CapabilityName
  readonly params: unknown
  readonly allowed: boolean
  readonly reason?: string
}

export interface StoryOptions {
  readonly skill?: string
  readonly homeRoot?: string
  /** @deprecated Use `homeRoot`. */
  readonly workspaceRoot?: string
  readonly declaredCapabilities?: CapabilityDeclarations
  readonly create: (host: HostCapabilityClient) => BabaProgram | SurfaceGlobal | Promise<BabaProgram | SurfaceGlobal>
  readonly host?: MockHostHandlers
  /** Blueprint state to share: give two stories the same `mockBlueprintState()` and they are babas of one home. */
  readonly blueprint?: MockBlueprintState
  readonly initialSnapshot?: unknown
}

export type StoryActOutcome =
  | { readonly ok: true; readonly status: 200; readonly gen: number; readonly quiet: boolean; readonly summary?: string; readonly route?: string }
  | { readonly ok: false; readonly status: 422; readonly gen: number; readonly reason: string }
  | { readonly ok: false; readonly status: 409; readonly expectedGen: number; readonly currentGen: number; readonly diff?: ViewDiff }

export interface StoryActor {
  readonly name: "agent" | "person"
  readonly gen: number
  view(route?: string, opts?: { full?: boolean }): Promise<{ readonly gen: number; readonly snapshot: ShownView; readonly read: ViewReadResult }>
  act(action: string, payload?: unknown, opts?: { gen?: number; route?: string }): Promise<StoryActOutcome>
}

export interface StoryHarness {
  readonly agent: StoryActor
  readonly person: StoryActor
  readonly syscalls: readonly RecordedSyscall[]
  readonly gen: number
  readonly checkpoint: unknown
  dump(): Promise<unknown>
  load(snapshot: unknown): Promise<void>
  roundTrip(route?: string): Promise<{ readonly before: ShownView; readonly after: ShownView; readonly identical: boolean }>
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
  syscalls: RecordedSyscall[],
  blueprint: MockBlueprintState,
): HostCapabilityClient {
  const skill = options.skill ?? "story-skill"
  const homeRoot = options.homeRoot ?? options.workspaceRoot ?? "/home"
  const declared = options.declaredCapabilities
  const handlers = options.host ?? {}
  let watchSeq = 0

  function enforce(
    capability: CapabilityName,
    extra: { targetPath?: string; command?: string; netUrl?: string },
    params: unknown,
  ): void {
    const decision = evaluateCapability({
      skill,
      capability,
      homeRoot,
      declared,
      ...(extra.targetPath !== undefined ? { targetPath: extra.targetPath, canonicalTargetPath: extra.targetPath } : {}),
      ...(extra.command !== undefined ? { command: extra.command } : {}),
      ...(extra.netUrl !== undefined ? { netUrl: extra.netUrl } : {}),
    })

    if (!decision.allowed) {
      syscalls.push({ method: capability, params, allowed: false, reason: decision.reason })
      throw new MockHostError({ code: decision.code, message: decision.reason })
    }

    syscalls.push({ method: capability, params, allowed: true })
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
  const syscalls: RecordedSyscall[] = []
  const host = createMockHost(options, syscalls, options.blueprint ?? mockBlueprintState())
  let program = await options.create(host)
  let currentGen = 0
  let checkpoint: unknown = undefined

  if (options.initialSnapshot !== undefined) {
    await program.load(options.initialSnapshot)
    checkpoint = cloneJson(options.initialSnapshot)
  }

  const show = async (route: string): Promise<ShownView> => withActions(await program.view(route))
  const cursors = new RouteCursorStore()
  const skillName = options.skill ?? "story-skill"

  function makeActor(name: "agent" | "person"): StoryActor {
    return {
      name,
      get gen(): number {
        return currentGen
      },

      async view(route = "/", opts?: { full?: boolean }) {
        const snapshot = await show(route)
        const read = cursors.read(`${name}:${skillName}`, snapshot, currentGen, opts?.full ?? false)

        return { gen: currentGen, snapshot, read }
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
          checkpoint = cloneJson(await program.dump())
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
    syscalls,
    get gen(): number {
      return currentGen
    },
    get checkpoint(): unknown {
      return checkpoint
    },
    async dump(): Promise<unknown> {
      return cloneJson(await program.dump())
    },
    async load(snapshot: unknown): Promise<void> {
      await program.load(cloneJson(snapshot))
    },
    async roundTrip(route = "/"): Promise<{ readonly before: ShownView; readonly after: ShownView; readonly identical: boolean }> {
      const before = await show(route)
      const dumped = cloneJson(await program.dump())
      const freshProgram = await options.create(host)
      await freshProgram.load(dumped)
      program = freshProgram
      const after = await show(route)
      const identical = JSON.stringify(before) === JSON.stringify(after)

      return { before, after, identical }
    },
  }
}
