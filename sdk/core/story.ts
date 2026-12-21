// Pure defineSurface authoring helper and black-box story() test harness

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
  GuardrailsMode,
  HostCapabilityClient,
  NetParams,
  NetResult,
  PermissionStoreData,
  SurfaceErrorShape,
  SurfaceGlobal,
  ViewDiff,
  ViewReadResult,
  ViewSnapshot,
} from "../contracts/index.ts"
import { checkGen, RouteCursorStore } from "./diff.ts"
import { evaluateCapability } from "./policy.ts"

export interface DefineSurfaceSpec<TState> {
  readonly initial: () => TState
  readonly view: (state: Readonly<TState>, route: string) => ViewSnapshot | Promise<ViewSnapshot>
  readonly act: (
    state: TState,
    handle: string,
    payload: unknown,
    context?: ActContext,
  ) => ActResult | Promise<ActResult>
  readonly load?: (snapshot: unknown) => TState
  readonly enforceOfferedHandles?: boolean
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function defineSurface<TState>(spec: DefineSurfaceSpec<TState>): SurfaceGlobal {
  let state = spec.initial()

  return {
    async view(route: string): Promise<ViewSnapshot> {
      const normalizedRoute = route.startsWith("/") ? route : `/${route}`

      return spec.view(state, normalizedRoute)
    },

    async act(handle: string, payload?: unknown, context?: ActContext): Promise<ActResult> {
      if (spec.enforceOfferedHandles) {
        const currentView = await spec.view(state, context?.route ?? "/")
        const offered = currentView.handles.some((h) => h.name === handle)

        if (!offered) {
          return { ok: false, status: 422, reason: `handle "${handle}" is not offered in current state` }
        }
      }

      const backup = cloneJson(state)
      const result = await spec.act(state, handle, payload, context)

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
  readonly decision: "allow" | "deny"
  readonly reason?: string
}

export interface StoryOptions {
  readonly skill?: string
  readonly workspaceRoot?: string
  readonly declaredCapabilities?: CapabilityDeclarations
  readonly grantedCapabilities?: CapabilityDeclarations
  readonly guardrails?: GuardrailsMode
  readonly bundleSha256?: string
  readonly create: (host: HostCapabilityClient) => SurfaceGlobal | Promise<SurfaceGlobal>
  readonly host?: MockHostHandlers
  readonly initialSnapshot?: unknown
}

export type StoryActOutcome =
  | { readonly ok: true; readonly status: 200; readonly gen: number; readonly quiet: boolean; readonly summary?: string; readonly route?: string }
  | { readonly ok: false; readonly status: 422; readonly gen: number; readonly reason: string }
  | { readonly ok: false; readonly status: 409; readonly expectedGen: number; readonly currentGen: number; readonly diff?: ViewDiff }

export interface StoryActor {
  readonly name: "agent" | "person"
  readonly gen: number
  view(route?: string, opts?: { full?: boolean }): Promise<{ readonly gen: number; readonly snapshot: ViewSnapshot; readonly read: ViewReadResult }>
  act(handle: string, payload?: unknown, opts?: { gen?: number; route?: string }): Promise<StoryActOutcome>
}

export interface StoryHarness {
  readonly agent: StoryActor
  readonly person: StoryActor
  readonly syscalls: readonly RecordedSyscall[]
  readonly gen: number
  readonly checkpoint: unknown
  dump(): Promise<unknown>
  load(snapshot: unknown): Promise<void>
  roundTrip(route?: string): Promise<{ readonly before: ViewSnapshot; readonly after: ViewSnapshot; readonly identical: boolean }>
}

export class MockHostError extends Error {
  readonly shape: SurfaceErrorShape

  constructor(shape: SurfaceErrorShape) {
    super(shape.message)
    this.name = "MockHostError"
    this.shape = shape
  }
}

function createMockHost(
  options: StoryOptions,
  syscalls: RecordedSyscall[],
): HostCapabilityClient {
  const skill = options.skill ?? "story-skill"
  const workspaceRoot = options.workspaceRoot ?? "/workspace"
  const bundleSha256 = options.bundleSha256 ?? "story-sha256"
  const declared = options.declaredCapabilities
  const granted = options.grantedCapabilities
  const handlers = options.host ?? {}
  let watchSeq = 0

  const store: PermissionStoreData = granted
    ? {
        schemaVersion: 1,
        grants: {
          [skill]: {
            bundleSha256,
            grantedAt: "2026-01-01T00:00:00.000Z",
            mode: "packed",
            capabilities: granted,
          },
        },
      }
    : { schemaVersion: 1, grants: {} }

  function enforce(
    capability: CapabilityName,
    extra: { targetPath?: string; command?: string; cwd?: string; netUrl?: string },
    params: unknown,
  ): void {
    const decision = evaluateCapability(
      {
        skill,
        capability,
        bundleSha256,
        bundleMode: "packed",
        workspaceRoot,
        declared,
        ...(options.guardrails !== undefined ? { guardrails: options.guardrails } : {}),
        ...(extra.targetPath !== undefined ? { targetPath: extra.targetPath, canonicalTargetPath: extra.targetPath } : {}),
        ...(extra.command !== undefined ? { command: extra.command } : {}),
        ...(extra.cwd !== undefined ? { cwd: extra.cwd, canonicalCwd: extra.cwd } : {}),
        ...(extra.netUrl !== undefined ? { netUrl: extra.netUrl } : {}),
      },
      store,
    )

    if (!decision.allowed) {
      syscalls.push({ method: capability, params, decision: "deny", reason: decision.reason })
      throw new MockHostError({ code: decision.code, message: decision.reason })
    }

    syscalls.push({ method: capability, params, decision: "allow" })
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
      enforce("host.exec", { command: params.command, ...(params.cwd ? { cwd: params.cwd } : {}) }, params)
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
  }
}

export async function story(options: StoryOptions): Promise<StoryHarness> {
  const syscalls: RecordedSyscall[] = []
  const host = createMockHost(options, syscalls)
  let surface = await options.create(host)
  let currentGen = 0
  let checkpoint: unknown = undefined

  if (options.initialSnapshot !== undefined) {
    await surface.load(options.initialSnapshot)
    checkpoint = cloneJson(options.initialSnapshot)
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
        const snapshot = await surface.view(route)
        const read = cursors.read(`${name}:${skillName}`, snapshot, currentGen, opts?.full ?? false)

        return { gen: currentGen, snapshot, read }
      },

      async act(handle: string, payload?: unknown, opts?: { gen?: number; route?: string }): Promise<StoryActOutcome> {
        if (opts?.gen !== undefined) {
          const check = checkGen(opts.gen, currentGen)

          if (!check.ok) {
            const latestView = await surface.view(opts.route ?? "/")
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

        const result = await surface.act(handle, payload, opts?.route ? { route: opts.route } : undefined)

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
          checkpoint = cloneJson(await surface.dump())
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
      return cloneJson(await surface.dump())
    },
    async load(snapshot: unknown): Promise<void> {
      await surface.load(cloneJson(snapshot))
    },
    async roundTrip(route = "/"): Promise<{ readonly before: ViewSnapshot; readonly after: ViewSnapshot; readonly identical: boolean }> {
      const before = await surface.view(route)
      const dumped = cloneJson(await surface.dump())
      const freshSurface = await options.create(host)
      await freshSurface.load(dumped)
      surface = freshSurface
      const after = await surface.view(route)
      const identical = JSON.stringify(before) === JSON.stringify(after)

      return { before, after, identical }
    },
  }
}
