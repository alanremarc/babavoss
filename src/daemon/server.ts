// Surface OS Host Daemon microkernel: HTTP/*.localhost router, WS RPC bridge, lease & checkpoint engine

import { readFile, stat } from "node:fs/promises"
import { extname, join, resolve } from "node:path"
import type { Server, ServerWebSocket } from "bun"
import { ERROR_CODES } from "../contracts/index.ts"
import type {
  ActResult,
  ApiActRequest,
  ApiActResponse,
  ApiBatchRequest,
  ApiBatchResponse,
  ApiBatchStepResult,
  ApiDiagnoseResponse,
  ApiListResponse,
  ApiPermitRequest,
  ApiPermitResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ApiViewRequest,
  ApiViewResponse,
  AuditLog,
  CapabilityDeclarations,
  DaemonInfo,
  DiscoveredSkill,
  HeadlessInstance,
  HeadlessRuntime,
  HostCapabilities,
  PermissionStore,
  RpcClientToDaemon,
  RpcDaemonToClient,
  SaveEnvelope,
  SaveStore,
  SkillRegistry,
  SurfaceErrorShape,
  ViewSnapshot,
} from "../contracts/index.ts"
import {
  analyzeAuditEvents,
  checkGen,
  isValidSlug,
  LeaseManager,
  parseHostHeader,
  RouteCursorStore,
} from "../core/index.ts"
import { injectBootstrapIntoHtml } from "./bootstrap.ts"
import { CapabilityDeniedError, DaemonHostCapabilities } from "./capabilities.ts"
import { resolveDaemonPort, resolveSurfaceHome } from "./home.ts"
import type { SurfaceHomePaths } from "./home.ts"
import { CompositeHeadlessRuntime, LightpandaRuntime } from "./headless-lightpanda.ts"
import { WorkerHeadlessRuntime } from "./headless-worker.ts"
import { renderLauncherHtml } from "./launcher.ts"
import { buildSkillBundleToDir, FileSkillRegistry } from "./registry.ts"
import {
  FileAuditLog,
  FilePermissionStore,
  FileSaveStore,
  removeDaemonInfo,
  writeDaemonInfo,
} from "./stores.ts"

const DAEMON_VERSION = "0.1.0"

const MIME_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
}

interface LaunchTokenRecord {
  readonly token: string
  readonly session: string
  readonly skill: string
  readonly projectDir: string
  readonly headless: boolean
  readonly createdAt: number
}

interface WsSocketData {
  readonly clientId: string
  readonly session: string
  readonly skill: string
  readonly projectDir: string
  readonly launchToken: string
  readonly headless: boolean
}

interface ConnectedClient {
  readonly clientId: string
  readonly ws: ServerWebSocket<WsSocketData>
  readonly role: "browser" | "headless"
  ready: boolean
  readonly readyPromise: Promise<void>
  resolveReady: () => void
  readonly pending: Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>
}

interface SlotRuntime {
  readonly session: string
  readonly skill: string
  projectDir: string
  readonly clients: Map<string, ConnectedClient>
  headlessInstance: HeadlessInstance | null
  queue: Promise<void>
  loadedFromDisk: boolean
  waitingLeaderResolvers: Array<() => void>
}

export interface SurfaceDaemonOptions {
  readonly home?: string
  readonly port?: number
  readonly defaultProjectDir?: string
  readonly defaultSession?: string
  readonly headlessRuntime?: HeadlessRuntime
  readonly saveStore?: SaveStore
  readonly permissionStore?: PermissionStore
  readonly auditLog?: AuditLog
  readonly skillRegistry?: SkillRegistry
  readonly hostCapabilities?: HostCapabilities
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  })
}

function byteLength(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8")
}

export class SurfaceDaemon {
  readonly paths: SurfaceHomePaths
  readonly token: string
  private readonly requestedPort: number
  private readonly defaultProjectDir: string
  private readonly defaultSession: string
  private readonly leases = new LeaseManager()
  private readonly cursors = new RouteCursorStore()
  private readonly saves: SaveStore
  private readonly permissions: PermissionStore
  private readonly audit: AuditLog
  private readonly registry: SkillRegistry
  private readonly capabilities: HostCapabilities
  private readonly headless: HeadlessRuntime
  private readonly launchTokens = new Map<string, LaunchTokenRecord>()
  private readonly slots = new Map<string, SlotRuntime>()
  private readonly devBuildCache = new Map<string, { sha: string; dir: string }>()
  private server: Server<WsSocketData> | null = null
  private startedAt = 0
  private rpcSeq = 0

  constructor(options: SurfaceDaemonOptions = {}) {
    this.paths = resolveSurfaceHome(options.home)
    this.requestedPort = resolveDaemonPort(options.port)
    this.defaultProjectDir = resolve(options.defaultProjectDir ?? process.cwd())
    this.defaultSession = options.defaultSession ?? "main"
    this.token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "")

    this.saves = options.saveStore ?? new FileSaveStore(this.paths)
    this.permissions = options.permissionStore ?? new FilePermissionStore(this.paths)
    this.audit = options.auditLog ?? new FileAuditLog(this.paths)
    this.registry = options.skillRegistry ?? new FileSkillRegistry(this.paths.globalSkillsDir)
    this.capabilities = options.hostCapabilities ?? new DaemonHostCapabilities(this.permissions, this.audit)
    this.headless = options.headlessRuntime ?? new CompositeHeadlessRuntime(
      new LightpandaRuntime(),
      new WorkerHeadlessRuntime(),
    )
  }

  get port(): number {
    return this.server?.port ?? this.requestedPort
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.port}`
  }

  getLeaseOwner(session: string, skill: string): "idle" | "headless" | "browser" {
    return this.leases.getSnapshot(session, skill).owner
  }

  private slotKey(session: string, skill: string): string {
    return `${session}\0${skill}`
  }

  private getOrCreateSlot(session: string, skill: string, projectDir: string): SlotRuntime {
    const k = this.slotKey(session, skill)
    const existing = this.slots.get(k)

    if (existing) {
      if (projectDir) {
        existing.projectDir = projectDir
      }

      return existing
    }

    const slot: SlotRuntime = {
      session,
      skill,
      projectDir,
      clients: new Map(),
      headlessInstance: null,
      queue: Promise.resolve(),
      loadedFromDisk: false,
      waitingLeaderResolvers: [],
    }
    this.slots.set(k, slot)

    return slot
  }

  private enqueue<T>(slot: SlotRuntime, task: () => Promise<T>): Promise<T> {
    const next = slot.queue.then(task, task)
    slot.queue = next.then(() => undefined, () => undefined)

    return next
  }

  private nextRpcId(prefix: string): string {
    this.rpcSeq += 1

    return `${prefix}-${this.rpcSeq}`
  }

  private mintLaunchToken(session: string, skill: string, projectDir: string, headless: boolean): string {
    const token = crypto.randomUUID().replace(/-/g, "")
    this.launchTokens.set(token, {
      token,
      session,
      skill,
      projectDir,
      headless,
      createdAt: Date.now(),
    })

    return token
  }

  private sendToClient(client: ConnectedClient, msg: RpcDaemonToClient): void {
    try {
      client.ws.send(JSON.stringify(msg))
    } catch {
      // Socket closed
    }
  }

  private callClient<T>(
    client: ConnectedClient,
    buildFrame: (id: string) => RpcDaemonToClient,
    timeoutMs = 10_000,
  ): Promise<T> {
    const id = this.nextRpcId("rpc")

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        client.pending.delete(id)
        reject(new Error(`RPC timeout calling client ${client.clientId}`))
      }, timeoutMs)

      client.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value as T)
        },
        reject: (err) => {
          clearTimeout(timer)
          reject(err)
        },
      })

      this.sendToClient(client, buildFrame(id))
    })
  }

  private getLeaderClient(slot: SlotRuntime): ConnectedClient | null {
    const snap = this.leases.getSnapshot(slot.session, slot.skill)

    if (!snap.leaderClientId) {
      return null
    }

    return slot.clients.get(snap.leaderClientId) ?? null
  }

  private async hydrateGenFromDisk(slot: SlotRuntime): Promise<SaveEnvelope | null> {
    const saved = await this.saves.load(slot.session, slot.skill)

    if (!slot.loadedFromDisk) {
      slot.loadedFromDisk = true
      if (saved) {
        this.leases.setGen(slot.session, slot.skill, saved.gen)
      }
    }

    return saved
  }

  private async persistCheckpoint(slot: SlotRuntime, leader: ConnectedClient, gen: number): Promise<void> {
    const state = await this.callClient<unknown>(leader, (id) => ({ type: "vm_dump", id }))
    const envelope: SaveEnvelope = {
      schemaVersion: 1,
      skill: slot.skill,
      session: slot.session,
      gen,
      savedAt: new Date().toISOString(),
      state,
    }
    await this.saves.save(envelope)
  }

  private async ensureLeader(slot: SlotRuntime, skill: DiscoveredSkill): Promise<ConnectedClient> {
    const existing = this.getLeaderClient(slot)

    if (existing) {
      await existing.readyPromise

      return existing
    }

    const saved = await this.hydrateGenFromDisk(slot)
    const launchToken = this.mintLaunchToken(slot.session, slot.skill, slot.projectDir, true)
    const pageUrl = `http://${skill.name}.${slot.session}.localhost:${this.port}/`
    const rpcUrl = `ws://127.0.0.1:${this.port}/__surface/rpc?token=${encodeURIComponent(launchToken)}&skill=${encodeURIComponent(skill.name)}&session=${encodeURIComponent(slot.session)}`

    const leaderConnected = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for headless VM for ${skill.name} to connect`))
      }, 10_000)

      slot.waitingLeaderResolvers.push(() => {
        clearTimeout(timer)
        resolve()
      })
    })

    const instance = await this.headless.launch({
      session: slot.session,
      skill,
      pageUrl,
      rpcUrl,
      launchToken,
    })
    slot.headlessInstance = instance

    await leaderConnected
    const leader = this.getLeaderClient(slot)

    if (!leader) {
      throw new Error(`Headless VM for ${skill.name} connected without acquiring lease`)
    }

    await leader.readyPromise

    if (saved) {
      await this.callClient(leader, (id) => ({ type: "vm_load", id, snapshot: saved.state }))
    }

    return leader
  }

  private async pushViewToFollowers(slot: SlotRuntime, gen: number, view: ViewSnapshot, excludeClientId?: string): Promise<void> {
    for (const client of slot.clients.values()) {
      if (client.role === "browser" && client.clientId !== excludeClientId) {
        this.sendToClient(client, { type: "view_push", gen, view })
      }
    }
  }

  private async handleWsHello(client: ConnectedClient, data: WsSocketData, steal: boolean): Promise<void> {
    const slot = this.getOrCreateSlot(data.session, data.skill, data.projectDir)

    if (client.role === "headless") {
      // Headless connects during ensureLeader which already owns slot.queue
      const saved = await this.hydrateGenFromDisk(slot)
      const currentSnap = this.leases.getSnapshot(slot.session, slot.skill)

      if (currentSnap.state === "IDLE") {
        const woke = this.leases.wakeHeadless(slot.session, slot.skill, client.clientId)

        if (woke.effect) {
          await this.audit.append({
            ts: new Date().toISOString(),
            session: slot.session,
            skill: slot.skill,
            actor: "system",
            kind: "lease",
            from: woke.effect.from,
            to: woke.effect.to,
            reason: woke.effect.reason,
          })
        }

        this.sendToClient(client, {
          type: "lease_assigned",
          role: "leader",
          clientId: client.clientId,
          gen: woke.snapshot.gen,
          hasSnapshot: saved !== null,
          ...(saved !== null ? { snapshot: saved.state } : {}),
        })

        const resolvers = slot.waitingLeaderResolvers.splice(0)
        for (const resolve of resolvers) {
          resolve()
        }
      } else {
        this.sendToClient(client, { type: "lease_demoted", reason: "browser holds lease" })
      }

      return
    }

    await this.enqueue(slot, async () => {
      const saved = await this.hydrateGenFromDisk(slot)
      const currentSnap = this.leases.getSnapshot(slot.session, slot.skill)

      // Real browser connecting
      let latestSnapshot: SaveEnvelope | null = saved

      if (currentSnap.state === "HEADLESS_LEADER") {
        const headlessClient = this.getLeaderClient(slot)

        if (headlessClient) {
          try {
            await headlessClient.readyPromise
            await this.persistCheckpoint(slot, headlessClient, currentSnap.gen)
            latestSnapshot = await this.saves.load(slot.session, slot.skill)
          } catch {
            // Fall back to last write-through save.json
          }
          try {
            headlessClient.ws.close(1000, "handoff to browser")
          } catch {
            // Ignore close errors
          }
          slot.clients.delete(headlessClient.clientId)
        }

        if (slot.headlessInstance) {
          const toStop = slot.headlessInstance
          slot.headlessInstance = null
          await toStop.stop().catch(() => {})
        }
      } else if (currentSnap.state === "BROWSER_LEADER" && steal) {
        const priorLeader = this.getLeaderClient(slot)

        if (priorLeader && priorLeader.clientId !== client.clientId) {
          try {
            await this.persistCheckpoint(slot, priorLeader, currentSnap.gen)
            latestSnapshot = await this.saves.load(slot.session, slot.skill)
          } catch {
            // Use last write-through save.json
          }
          this.sendToClient(priorLeader, { type: "lease_demoted", reason: "lease stolen by another tab" })
        }
      }

      const connected = this.leases.connectBrowser(slot.session, slot.skill, client.clientId, steal)

      if (connected.effect) {
        await this.audit.append({
          ts: new Date().toISOString(),
          session: slot.session,
          skill: slot.skill,
          actor: "person",
          kind: "lease",
          from: connected.effect.from,
          to: connected.effect.to,
          reason: connected.effect.reason,
        })
      }

      this.sendToClient(client, {
        type: "lease_assigned",
        role: connected.assignedRole,
        clientId: client.clientId,
        gen: connected.snapshot.gen,
        hasSnapshot: connected.assignedRole === "leader" && latestSnapshot !== null,
        ...(connected.assignedRole === "leader" && latestSnapshot !== null ? { snapshot: latestSnapshot.state } : {}),
      })

      if (connected.assignedRole === "follower") {
        const leader = this.getLeaderClient(slot)

        if (leader) {
          try {
            const view = await this.callClient<ViewSnapshot>(leader, (id) => ({ type: "vm_view", id, route: "/" }))
            this.sendToClient(client, { type: "view_push", gen: connected.snapshot.gen, view })
          } catch {
            // Leader not ready yet
          }
        }
      }
    })
  }

  private async handleWsDisconnect(client: ConnectedClient, data: WsSocketData): Promise<void> {
    const slot = this.slots.get(this.slotKey(data.session, data.skill))

    if (!slot) {
      return
    }

    for (const pending of client.pending.values()) {
      pending.reject(new Error(`Client ${client.clientId} disconnected`))
    }
    client.pending.clear()
    slot.clients.delete(client.clientId)

    await this.enqueue(slot, async () => {
      const disconnected = this.leases.disconnectClient(slot.session, slot.skill, client.clientId)

      if (disconnected.effect) {
        await this.audit.append({
          ts: new Date().toISOString(),
          session: slot.session,
          skill: slot.skill,
          actor: client.role === "browser" ? "person" : "system",
          kind: "lease",
          from: disconnected.effect.from,
          to: disconnected.effect.to,
          reason: disconnected.effect.reason,
        })

        if (disconnected.effect.promoteClientId) {
          const promoted = slot.clients.get(disconnected.effect.promoteClientId)

          if (promoted) {
            const saved = await this.saves.load(slot.session, slot.skill)
            this.sendToClient(promoted, {
              type: "lease_promoted",
              gen: disconnected.snapshot.gen,
              hasSnapshot: saved !== null,
              ...(saved !== null ? { snapshot: saved.state } : {}),
            })
          }
        }
      }

      if (slot.clients.size === 0) {
        await this.capabilities.closeWatches?.(slot.session, slot.skill)
      }
    })
  }

  private async handleSyscall(client: ConnectedClient, data: WsSocketData, msg: Extract<RpcClientToDaemon, { type: "syscall" }>): Promise<void> {
    const skill = await this.registry.find(data.projectDir, data.skill)

    if (!skill) {
      this.sendToClient(client, {
        type: "syscall_result",
        id: msg.id,
        ok: false,
        error: { code: ERROR_CODES.E_NOT_FOUND, message: `skill "${data.skill}" not found` },
      })

      return
    }

    try {
      const result = await this.capabilities.execute(msg.method, msg.params, {
        session: data.session,
        skill,
        workspaceRoot: data.projectDir,
        emitWatchEvent: (event) => {
          this.sendToClient(client, { type: "fs_watch_event", event })
        },
      })
      this.sendToClient(client, { type: "syscall_result", id: msg.id, ok: true, result })
    } catch (err) {
      const shape: SurfaceErrorShape = err instanceof CapabilityDeniedError
        ? err.shape
        : { code: ERROR_CODES.E_INTERNAL, message: err instanceof Error ? err.message : String(err) }
      this.sendToClient(client, { type: "syscall_result", id: msg.id, ok: false, error: shape })
    }
  }

  private async handlePersonAct(
    client: ConnectedClient,
    data: WsSocketData,
    msg: Extract<RpcClientToDaemon, { type: "person_act" }>,
  ): Promise<void> {
    const slot = this.getOrCreateSlot(data.session, data.skill, data.projectDir)

    await this.enqueue(slot, async () => {
      const start = performance.now()
      const leader = this.getLeaderClient(slot)

      if (!leader) {
        this.sendToClient(client, {
          type: "error",
          error: { code: ERROR_CODES.E_LEASE_LOST, message: "no active leader for skill" },
        })

        return
      }

      await leader.readyPromise
      const genBefore = this.leases.getSnapshot(slot.session, slot.skill).gen
      const result = await this.callClient<ActResult>(leader, (id) => ({
        type: "vm_act",
        id,
        handle: msg.handle,
        payload: msg.payload,
      }))

      if (!result.ok) {
        await this.audit.append({
          ts: new Date().toISOString(),
          session: slot.session,
          skill: slot.skill,
          actor: "person",
          kind: "act",
          handle: msg.handle,
          genBefore,
          genAfter: genBefore,
          status: 422,
          quiet: false,
          reason: result.reason,
          latencyMs: Math.round(performance.now() - start),
        })
        this.sendToClient(client, {
          type: "person_act_result",
          id: msg.id,
          gen: genBefore,
          result,
        })

        return
      }

      const quiet = result.quiet ?? false
      const genAfter = quiet ? genBefore : this.leases.advanceGen(slot.session, slot.skill)

      if (!quiet) {
        await this.persistCheckpoint(slot, leader, genAfter)
      }

      const route = result.route ?? msg.route ?? "/"
      const view = await this.callClient<ViewSnapshot>(leader, (id) => ({ type: "vm_view", id, route }))

      await this.audit.append({
        ts: new Date().toISOString(),
        session: slot.session,
        skill: slot.skill,
        actor: "person",
        kind: "act",
        handle: msg.handle,
        genBefore,
        genAfter,
        status: 200,
        quiet,
        latencyMs: Math.round(performance.now() - start),
      })

      this.sendToClient(client, {
        type: "person_act_result",
        id: msg.id,
        gen: genAfter,
        result,
        view,
      })

      await this.pushViewToFollowers(slot, genAfter, view, client.clientId)
    })
  }

  private async handlePersonView(
    client: ConnectedClient,
    data: WsSocketData,
    msg: Extract<RpcClientToDaemon, { type: "person_view" }>,
  ): Promise<void> {
    const slot = this.getOrCreateSlot(data.session, data.skill, data.projectDir)

    await this.enqueue(slot, async () => {
      const leader = this.getLeaderClient(slot)

      if (!leader) {
        return
      }
      await leader.readyPromise
      const gen = this.leases.getSnapshot(slot.session, slot.skill).gen
      const view = await this.callClient<ViewSnapshot>(leader, (id) => ({ type: "vm_view", id, route: msg.route }))
      this.sendToClient(client, { type: "person_view_result", id: msg.id, gen, view })
    })
  }

  private async handleStateFlush(data: WsSocketData, state: unknown): Promise<void> {
    const snap = this.leases.getSnapshot(data.session, data.skill)
    await this.saves.save({
      schemaVersion: 1,
      skill: data.skill,
      session: data.session,
      gen: snap.gen,
      savedAt: new Date().toISOString(),
      state,
    })
  }

  async performView(req: ApiViewRequest): Promise<ApiViewResponse> {
    const projectDir = resolve(req.projectDir ?? this.defaultProjectDir)
    const skill = await this.registry.find(projectDir, req.skill)

    if (!skill) {
      throw new Error(`Skill "${req.skill}" not found in ${projectDir}`)
    }

    const slot = this.getOrCreateSlot(req.session, req.skill, projectDir)

    return this.enqueue(slot, async () => {
      const start = performance.now()
      const leader = await this.ensureLeader(slot, skill)
      const route = req.route || "/"
      const snapshot = await this.callClient<ViewSnapshot>(leader, (id) => ({ type: "vm_view", id, route }))
      const gen = this.leases.getSnapshot(req.session, req.skill).gen
      const read = this.cursors.read(req.session, req.skill, snapshot, gen, req.full ?? false)
      const notices = this.leases.drainNotices(req.session)

      await this.audit.append({
        ts: new Date().toISOString(),
        session: req.session,
        skill: req.skill,
        actor: "agent",
        kind: "view",
        route: snapshot.route,
        gen,
        viewBytes: byteLength(snapshot),
        diffBytes: byteLength(read),
        latencyMs: Math.round(performance.now() - start),
      })

      return {
        session: req.session,
        skill: req.skill,
        notices,
        result: read,
      }
    })
  }

  async performAct(req: ApiActRequest): Promise<ApiActResponse> {
    const projectDir = resolve(req.projectDir ?? this.defaultProjectDir)
    const skill = await this.registry.find(projectDir, req.skill)

    if (!skill) {
      throw new Error(`Skill "${req.skill}" not found in ${projectDir}`)
    }

    const slot = this.getOrCreateSlot(req.session, req.skill, projectDir)

    return this.enqueue(slot, async () => {
      const start = performance.now()
      const leader = await this.ensureLeader(slot, skill)
      const currentGen = this.leases.getSnapshot(req.session, req.skill).gen
      const genCheck = checkGen(req.gen, currentGen)
      const notices = this.leases.drainNotices(req.session)

      if (!genCheck.ok) {
        const route = req.route ?? "/"
        const latestView = await this.callClient<ViewSnapshot>(leader, (id) => ({ type: "vm_view", id, route }))
        const diff = this.cursors.diffAgainstCursor(req.session, req.skill, latestView)

        await this.audit.append({
          ts: new Date().toISOString(),
          session: req.session,
          skill: req.skill,
          actor: "agent",
          kind: "act",
          handle: req.handle,
          genBefore: req.gen,
          genAfter: currentGen,
          status: 409,
          quiet: false,
          latencyMs: Math.round(performance.now() - start),
        })

        return {
          ok: false,
          status: 409,
          session: req.session,
          skill: req.skill,
          expectedGen: genCheck.expectedGen,
          currentGen: genCheck.currentGen,
          ...(diff ? { diff } : {}),
          view: latestView,
          notices,
        }
      }

      const result = await this.callClient<ActResult>(leader, (id) => ({
        type: "vm_act",
        id,
        handle: req.handle,
        payload: req.payload,
      }))

      if (!result.ok) {
        await this.audit.append({
          ts: new Date().toISOString(),
          session: req.session,
          skill: req.skill,
          actor: "agent",
          kind: "act",
          handle: req.handle,
          genBefore: currentGen,
          genAfter: currentGen,
          status: 422,
          quiet: false,
          reason: result.reason,
          latencyMs: Math.round(performance.now() - start),
        })

        return {
          ok: false,
          status: 422,
          session: req.session,
          skill: req.skill,
          gen: currentGen,
          reason: result.reason,
          notices,
        }
      }

      const quiet = result.quiet ?? false
      const genAfter = quiet ? currentGen : this.leases.advanceGen(req.session, req.skill)

      if (!quiet) {
        await this.persistCheckpoint(slot, leader, genAfter)
      }

      const targetRoute = result.route ?? req.route ?? "/"
      const updatedView = await this.callClient<ViewSnapshot>(leader, (id) => ({
        type: "vm_view",
        id,
        route: targetRoute,
      }))
      const read = this.cursors.read(req.session, req.skill, updatedView, genAfter, false)

      await this.audit.append({
        ts: new Date().toISOString(),
        session: req.session,
        skill: req.skill,
        actor: "agent",
        kind: "act",
        handle: req.handle,
        genBefore: currentGen,
        genAfter,
        status: 200,
        quiet,
        latencyMs: Math.round(performance.now() - start),
      })

      await this.pushViewToFollowers(slot, genAfter, updatedView)

      return {
        ok: true,
        status: 200,
        session: req.session,
        skill: req.skill,
        gen: genAfter,
        quiet,
        ...(result.route ? { route: result.route } : {}),
        ...(result.summary ? { summary: result.summary } : {}),
        notices,
        view: read,
      }
    })
  }

  async performBatch(req: ApiBatchRequest): Promise<ApiBatchResponse> {
    const results: ApiBatchStepResult[] = []
    const allNotices: Array<ApiViewResponse["notices"][number]> = []
    const expectedGenBySkill = new Map<string, number>()

    if (req.startGen !== undefined && req.steps.length > 0 && req.steps[0]) {
      expectedGenBySkill.set(req.steps[0].skill, req.startGen)
    }

    let ok = true

    for (let i = 0; i < req.steps.length; i += 1) {
      const step = req.steps[i]!

      try {
        if (step.kind === "view") {
          const res = await this.performView({
            session: req.session,
            skill: step.skill,
            route: step.route,
            full: step.full,
            ...(req.projectDir ? { projectDir: req.projectDir } : {}),
          })
          allNotices.push(...res.notices)
          expectedGenBySkill.set(step.skill, res.result.gen)
          results.push({
            index: i,
            step,
            ok: true,
            status: 200,
            gen: res.result.gen,
            view: res.result,
          })
        } else {
          let expectedGen = expectedGenBySkill.get(step.skill)

          if (expectedGen === undefined) {
            if (req.startGen !== undefined) {
              expectedGen = req.startGen
            } else {
              expectedGen = this.leases.getSnapshot(req.session, step.skill).gen
            }
          }

          const res = await this.performAct({
            session: req.session,
            skill: step.skill,
            handle: step.handle,
            payload: step.payload,
            gen: expectedGen,
            ...(step.route ? { route: step.route } : {}),
            ...(req.projectDir ? { projectDir: req.projectDir } : {}),
          })
          allNotices.push(...res.notices)

          if (res.ok) {
            expectedGenBySkill.set(step.skill, res.gen)
            results.push({
              index: i,
              step,
              ok: true,
              status: 200,
              gen: res.gen,
              act: res,
            })
          } else {
            ok = false
            results.push({
              index: i,
              step,
              ok: false,
              status: res.status,
              gen: res.status === 409 ? res.currentGen : res.gen,
              act: res,
            })
            break
          }
        }
      } catch (err) {
        ok = false
        results.push({
          index: i,
          step,
          ok: false,
          status: 500,
          error: {
            code: ERROR_CODES.E_INTERNAL,
            message: err instanceof Error ? err.message : String(err),
          },
        })
        break
      }
    }

    return {
      session: req.session,
      ok,
      notices: allNotices,
      results,
    }
  }

  async listSkills(session: string, projectDir: string): Promise<ApiListResponse> {
    const discovered = await this.registry.discover(projectDir)
    const skills: ApiSkillSummary[] = []

    for (const skill of discovered) {
      const snap = this.leases.getSnapshot(session, skill.name)
      let gen = snap.gen

      if (snap.state === "IDLE" && gen === 0) {
        const saved = await this.saves.load(session, skill.name)
        if (saved) {
          gen = saved.gen
        }
      }

      skills.push({
        name: skill.name,
        description: skill.manifest.description,
        version: skill.manifest.version,
        mode: skill.mode,
        hasUi: Boolean(skill.uiPath),
        bundleSha256: skill.bundleSha256,
        owner: snap.owner,
        gen,
        url: `http://${skill.name}.${session}.localhost:${this.port}/`,
        capabilities: skill.manifest.capabilities ?? {},
      })
    }

    const notices = this.leases.drainNotices(session)

    return { session, notices, skills }
  }

  async permitSkill(req: ApiPermitRequest): Promise<ApiPermitResponse> {
    const projectDir = resolve(req.projectDir ?? this.defaultProjectDir)
    const skill = await this.registry.find(projectDir, req.skill)

    if (!skill) {
      throw new Error(`Skill "${req.skill}" not found in ${projectDir}`)
    }

    const capabilities: CapabilityDeclarations = req.capabilities ?? skill.manifest.capabilities ?? {}
    const grantedAt = new Date().toISOString()

    await this.permissions.setGrant(skill.name, {
      bundleSha256: skill.bundleSha256,
      grantedAt,
      mode: skill.mode,
      ...(skill.mode === "dev" ? { workspaceRoot: projectDir } : {}),
      capabilities,
    })

    return {
      skill: skill.name,
      bundleSha256: skill.bundleSha256,
      mode: skill.mode,
      capabilities,
      grantedAt,
    }
  }

  async diagnoseSession(session: string): Promise<ApiDiagnoseResponse> {
    const [events, permissions] = await Promise.all([
      this.audit.read(session),
      this.permissions.load(),
    ])
    const report = analyzeAuditEvents(events, { permissions })

    return { session, report }
  }

  private async resolveServeDir(skill: DiscoveredSkill): Promise<string> {
    if (skill.mode === "packed") {
      return skill.distDir
    }

    const cached = this.devBuildCache.get(skill.dir)

    if (cached && cached.sha === skill.bundleSha256) {
      return cached.dir
    }

    const outDir = join(this.paths.root, ".dev-cache", skill.name)
    await buildSkillBundleToDir(skill.dir, outDir)
    this.devBuildCache.set(skill.dir, { sha: skill.bundleSha256, dir: outDir })

    return outDir
  }

  private async serveSkillAsset(
    req: Request,
    skillName: string,
    session: string,
    url: URL,
  ): Promise<Response> {
    const skill = await this.registry.find(this.defaultProjectDir, skillName)

    if (!skill) {
      return new Response(`Skill "${skillName}" not found`, { status: 404 })
    }

    const serveDir = await this.resolveServeDir(skill)
    const rawPath = decodeURIComponent(url.pathname)
    const relPath = rawPath === "/" ? "index.html" : rawPath.replace(/^\/+/, "")
    const fullPath = resolve(serveDir, relPath)

    if (!fullPath.startsWith(resolve(serveDir))) {
      return new Response("Forbidden", { status: 403 })
    }

    let exists = false

    try {
      const info = await stat(fullPath)
      exists = info.isFile()
    } catch {
      exists = false
    }

    if (!exists) {
      return new Response(`Asset not found: ${url.pathname}`, { status: 404 })
    }

    const ext = extname(fullPath).toLowerCase()
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream"
    const headers: Record<string, string> = {
      "content-type": contentType,
      "cache-control": "no-store",
    }

    if (skill.manifest.coopCoep) {
      headers["cross-origin-opener-policy"] = "same-origin"
      headers["cross-origin-embedder-policy"] = "require-corp"
    }

    if (ext === ".html") {
      const html = await readFile(fullPath, "utf8")
      const isHeadless = url.searchParams.get("__headless") === "1"
      const providedToken = url.searchParams.get("__token")
      const launchToken = isHeadless && providedToken && this.launchTokens.has(providedToken)
        ? providedToken
        : this.mintLaunchToken(session, skillName, this.defaultProjectDir, isHeadless)
      const hostHeader = req.headers.get("host") ?? `${skillName}.${session}.localhost:${this.port}`
      const rpcUrl = `ws://${hostHeader}/__surface/rpc?token=${encodeURIComponent(launchToken)}`
      const injected = injectBootstrapIntoHtml(html, {
        headless: isHeadless,
        rpcUrl,
        launchToken,
        skill: skillName,
        session,
      })
      headers["x-surface-launch-token"] = launchToken

      return new Response(injected, { status: 200, headers })
    }

    const bytes = await readFile(fullPath)

    return new Response(bytes, { status: 200, headers })
  }

  private isAuthorizedApi(req: Request): boolean {
    const auth = req.headers.get("authorization")

    return auth === `Bearer ${this.token}`
  }

  private async handleApiRequest(req: Request, url: URL): Promise<Response> {
    if (!this.isAuthorizedApi(req)) {
      return jsonResponse({ error: { code: ERROR_CODES.E_UNAUTHORIZED, message: "missing or invalid daemon token" } }, 401)
    }

    try {
      if (req.method === "GET" && url.pathname === "/__api/status") {
        const body: ApiStatusResponse = {
          pid: process.pid,
          port: this.port,
          version: DAEMON_VERSION,
          home: this.paths.root,
          uptimeMs: Date.now() - this.startedAt,
          headlessBackend: this.headless.name,
        }

        return jsonResponse(body)
      }

      if (req.method === "GET" && url.pathname === "/__api/ls") {
        const session = url.searchParams.get("session") ?? this.defaultSession
        const projectDir = url.searchParams.get("projectDir") ?? this.defaultProjectDir

        return jsonResponse(await this.listSkills(session, projectDir))
      }

      if (req.method === "POST" && url.pathname === "/__api/view") {
        const body = (await req.json()) as ApiViewRequest

        return jsonResponse(await this.performView(body))
      }

      if (req.method === "POST" && url.pathname === "/__api/act") {
        const body = (await req.json()) as ApiActRequest
        const res = await this.performAct(body)

        return jsonResponse(res, res.status)
      }

      if (req.method === "POST" && url.pathname === "/__api/batch") {
        const body = (await req.json()) as ApiBatchRequest

        return jsonResponse(await this.performBatch(body))
      }

      if (req.method === "POST" && url.pathname === "/__api/open") {
        const body = (await req.json()) as { session?: string; skill: string; projectDir?: string }
        const session = body.session ?? this.defaultSession
        const projectDir = resolve(body.projectDir ?? this.defaultProjectDir)
        const skill = await this.registry.find(projectDir, body.skill)

        if (!skill) {
          return jsonResponse({ error: { code: ERROR_CODES.E_NOT_FOUND, message: `skill "${body.skill}" not found` } }, 404)
        }

        return jsonResponse({
          session,
          skill: skill.name,
          url: `http://${skill.name}.${session}.localhost:${this.port}/`,
          fallbackUrl: `http://127.0.0.1:${this.port}/__open/${encodeURIComponent(session)}/${encodeURIComponent(skill.name)}`,
        })
      }

      if (req.method === "POST" && url.pathname === "/__api/permit") {
        const body = (await req.json()) as ApiPermitRequest

        return jsonResponse(await this.permitSkill(body))
      }

      if (req.method === "GET" && url.pathname === "/__api/diagnose") {
        const session = url.searchParams.get("session") ?? this.defaultSession

        return jsonResponse(await this.diagnoseSession(session))
      }

      if (req.method === "POST" && url.pathname === "/__api/shutdown") {
        setTimeout(() => {
          void this.stop()
        }, 15)

        return jsonResponse({ ok: true })
      }

      return jsonResponse({ error: { code: ERROR_CODES.E_NOT_FOUND, message: `unknown api route ${url.pathname}` } }, 404)
    } catch (err) {
      return jsonResponse(
        {
          error: {
            code: ERROR_CODES.E_INTERNAL,
            message: err instanceof Error ? err.message : String(err),
          },
        },
        500,
      )
    }
  }

  async start(): Promise<DaemonInfo> {
    this.startedAt = Date.now()
    const self = this

    this.server = Bun.serve<WsSocketData>({
      hostname: "127.0.0.1",
      port: this.requestedPort,

      async fetch(req, server): Promise<Response | undefined> {
        const url = new URL(req.url)

        if (url.pathname.startsWith("/__api/")) {
          return self.handleApiRequest(req, url)
        }

        if (url.pathname.startsWith("/__open/")) {
          const parts = url.pathname.slice("/__open/".length).split("/").filter(Boolean)
          const session = decodeURIComponent(parts[0] ?? "")
          const skill = decodeURIComponent(parts[1] ?? "")

          if (!isValidSlug(session) || !isValidSlug(skill)) {
            return new Response("Invalid session or skill name", { status: 400 })
          }

          return Response.redirect(`http://${skill}.${session}.localhost:${self.port}/`, 302)
        }

        const parsedHost = parseHostHeader(req.headers.get("host"))

        if (url.pathname === "/__surface/rpc") {
          const token = url.searchParams.get("token") ?? ""
          const record = self.launchTokens.get(token)

          if (!record) {
            return new Response("Invalid or expired launch token", { status: 401 })
          }

          if (parsedHost.kind === "skill") {
            if (parsedHost.skill !== record.skill || parsedHost.session !== record.session) {
              return new Response("Launch token origin mismatch", { status: 403 })
            }
          } else {
            const qSkill = url.searchParams.get("skill")
            const qSession = url.searchParams.get("session")

            if (qSkill !== record.skill || qSession !== record.session) {
              return new Response("Launch token scope mismatch", { status: 403 })
            }
          }

          const clientId = `${record.headless ? "hl" : "br"}-${crypto.randomUUID().slice(0, 8)}`
          const upgraded = server.upgrade(req, {
            data: {
              clientId,
              session: record.session,
              skill: record.skill,
              projectDir: record.projectDir,
              launchToken: token,
              headless: record.headless,
            },
          })

          if (upgraded) {
            return undefined
          }

          return new Response("WebSocket upgrade failed", { status: 400 })
        }

        if (parsedHost.kind === "launcher") {
          if (url.pathname === "/" || url.pathname === "") {
            const session = url.searchParams.get("session") ?? self.defaultSession
            const list = await self.listSkills(session, self.defaultProjectDir)
            const html = renderLauncherHtml(session, self.port, list.skills)

            return new Response(html, {
              status: 200,
              headers: { "content-type": "text/html; charset=utf-8" },
            })
          }

          return new Response("Not Found", { status: 404 })
        }

        if (parsedHost.kind === "skill") {
          return self.serveSkillAsset(req, parsedHost.skill, parsedHost.session, url)
        }

        return new Response(`Invalid Host header: ${parsedHost.host}`, { status: 400 })
      },

      websocket: {
        open(ws) {
          const data = ws.data
          const slot = self.getOrCreateSlot(data.session, data.skill, data.projectDir)
          let resolveReady = () => {}
          const readyPromise = new Promise<void>((resolve) => {
            resolveReady = resolve
          })
          const client: ConnectedClient = {
            clientId: data.clientId,
            ws,
            role: data.headless ? "headless" : "browser",
            ready: false,
            readyPromise,
            resolveReady,
            pending: new Map(),
          }
          slot.clients.set(data.clientId, client)
        },

        message(ws, raw) {
          const data = ws.data
          const slot = self.slots.get(self.slotKey(data.session, data.skill))
          const client = slot?.clients.get(data.clientId)

          if (!slot || !client) {
            return
          }

          let msg: RpcClientToDaemon

          try {
            msg = JSON.parse(typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8")) as RpcClientToDaemon
          } catch {
            return
          }

          if (msg.type === "hello") {
            void self.handleWsHello(client, data, msg.steal ?? false)
          } else if (msg.type === "ready") {
            if (!client.ready) {
              client.ready = true
              client.resolveReady()
            }
          } else if (msg.type === "reply") {
            const pending = client.pending.get(msg.id)

            if (!pending) {
              return
            }
            client.pending.delete(msg.id)
            if (msg.ok) {
              pending.resolve(msg.result)
            } else {
              const err = new Error(msg.error.message) as Error & { shape?: SurfaceErrorShape }
              err.shape = msg.error
              pending.reject(err)
            }
          } else if (msg.type === "syscall") {
            void self.handleSyscall(client, data, msg)
          } else if (msg.type === "person_act") {
            void self.handlePersonAct(client, data, msg)
          } else if (msg.type === "person_view") {
            void self.handlePersonView(client, data, msg)
          } else if (msg.type === "state_flush") {
            void self.handleStateFlush(data, msg.state)
          }
        },

        close(ws) {
          const data = ws.data
          const slot = self.slots.get(self.slotKey(data.session, data.skill))
          const client = slot?.clients.get(data.clientId)

          if (client) {
            void self.handleWsDisconnect(client, data)
          }
        },
      },
    })

    const info: DaemonInfo = {
      pid: process.pid,
      port: this.port,
      version: DAEMON_VERSION,
      token: this.token,
      startedAt: new Date(this.startedAt).toISOString(),
      home: this.paths.root,
    }

    await writeDaemonInfo(this.paths, info)

    return info
  }

  async stop(): Promise<void> {
    for (const slot of this.slots.values()) {
      if (slot.headlessInstance) {
        await slot.headlessInstance.stop().catch(() => {})
        slot.headlessInstance = null
      }
      for (const client of slot.clients.values()) {
        try {
          client.ws.close(1001, "daemon shutdown")
        } catch {
          // Ignore
        }
      }
      slot.clients.clear()
      await this.capabilities.closeWatches?.(slot.session, slot.skill)
    }

    this.slots.clear()

    if (this.server) {
      this.server.stop(true)
      this.server = null
    }

    await removeDaemonInfo(this.paths)
  }
}
