// BabaShell Host Daemon: pageId-first runtime, multi-route viewer shell, live reload, permission gate, and audit

import { readFile, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, extname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import type { Server, ServerWebSocket } from "bun"
import { ERROR_CODES } from "../contracts/index.ts"
import type {
  ActResult,
  ApiActRequest,
  ApiActResponse,
  ApiAddProjectRequest,
  ApiAuditResponse,
  ApiBatchRequest,
  ApiBatchResponse,
  ApiBatchStepResult,
  ApiClosePageRequest,
  ApiClosePageResponse,
  ApiDiagnoseResponse,
  ApiOpenPageRequest,
  ApiOpenPageResponse,
  ApiPagesResponse,
  ApiPageSummary,
  ApiPermissionsResponse,
  ApiPermitRequest,
  ApiPermitResponse,
  ApiProjectsResponse,
  ApiProjectSummary,
  ApiReloadPageRequest,
  ApiReloadPageResponse,
  ApiRestartResponse,
  ApiRevokeRequest,
  ApiRevokeResponse,
  ApiServiceActionResponse,
  ApiSkillsResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ApiViewRequest,
  ApiViewResponse,
  AuditEvent,
  AuditLog,
  CapabilityDeclarations,
  DaemonInfo,
  DiscoveredSkill,
  HeadlessInstance,
  HeadlessRuntime,
  HostCapabilities,
  HostHealth,
  HostRunMode,
  HostServiceManager,
  PageNotice,
  PendingPermissionAlert,
  PermissionStore,
  ProjectStore,
  RpcClientToDaemon,
  RpcDaemonToClient,
  SaveEnvelope,
  SaveStore,
  SettingsStore,
  ShellEvent,
  ShellEventKind,
  ShellSettings,
  ShellSettingsPatch,
  SkillGrantStatus,
  SkillRegistry,
  SurfaceErrorShape,
  ViewSnapshot,
} from "../contracts/index.ts"
import {
  analyzeAuditEvents,
  checkGen,
  isValidSlug,
  PageRegistry,
  parseHostHeader,
  RouteCursorStore,
} from "../core/index.ts"
import { injectBootstrapIntoHtml } from "./bootstrap.ts"
import { CapabilityDeniedError, DaemonHostCapabilities } from "./capabilities.ts"
import { browseDirectory, discoverLocalProjects, expandUserPath, pickNativeFolder } from "./fs-picker.ts"
import { CompositeHeadlessRuntime, LightpandaRuntime } from "./headless-lightpanda.ts"
import { loadHeadlessBundleFromDir, WorkerHeadlessRuntime } from "./headless-worker.ts"
import { resolveDaemonPort, resolveSurfaceHome } from "./home.ts"
import type { SurfaceHomePaths } from "./home.ts"
import { buildSkillBundleToDir, FileSkillRegistry, hashDirectory } from "./registry.ts"
import { getPromptwareSkillDetail, listPromptwareWorkspace } from "./promptware.ts"
import { detectRunMode, OsHostServiceManager } from "./service.ts"
import { ensureShellBundle, renderShellHtml } from "./shell.ts"
import {
  FileAuditLog,
  FilePermissionStore,
  FileProjectStore,
  FileSaveStore,
  FileSettingsStore,
  removeDaemonInfo,
  writeDaemonInfo,
} from "./stores.ts"
import { SkillWatcher } from "./watcher.ts"

const DAEMON_VERSION = "0.2.0"
const DAEMON_ENTRY = join(dirname(fileURLToPath(import.meta.url)), "run.ts")
const SSE_HEARTBEAT_MS = 15_000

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
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
}

interface LaunchTokenRecord {
  readonly token: string
  readonly pageId: string
  readonly skill: string
  readonly projectDir: string
  readonly headless: boolean
  readonly createdAt: number
}

interface WsSocketData {
  readonly clientId: string
  readonly pageId: string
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

interface PageRuntimeSlot {
  readonly pageId: string
  readonly skill: string
  projectDir: string
  readonly clients: Map<string, ConnectedClient>
  headlessInstance: HeadlessInstance | null
  queue: Promise<void>
  loadedFromDisk: boolean
  waitingLeaderResolvers: Array<() => void>
  reloading: boolean
}

export interface SurfaceDaemonOptions {
  readonly home?: string
  readonly port?: number
  readonly defaultProjectDir?: string
  readonly watchSkills?: boolean
  readonly runMode?: HostRunMode
  readonly serviceManager?: HostServiceManager
  readonly onRestart?: () => Promise<void>
  readonly headlessRuntime?: HeadlessRuntime
  readonly saveStore?: SaveStore
  readonly permissionStore?: PermissionStore
  readonly settingsStore?: SettingsStore
  readonly projectStore?: ProjectStore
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

function generatePageId(): string {
  return `p-${crypto.randomUUID().replace(/-/g, "").slice(0, 6)}`
}

export class SurfaceDaemon {
  readonly paths: SurfaceHomePaths
  readonly token: string
  readonly bootId: string
  private readonly requestedPort: number
  private readonly defaultProjectDir: string
  private readonly watchEnabled: boolean
  private readonly mode: HostRunMode
  private readonly customServiceManager: HostServiceManager | null
  private readonly onRestart?: () => Promise<void>
  private readonly pages = new PageRegistry()
  private readonly cursors = new RouteCursorStore()
  private readonly saves: SaveStore
  private readonly permissions: PermissionStore
  private readonly settings: SettingsStore
  private readonly projects: ProjectStore
  private readonly audit: AuditLog
  private readonly registry: SkillRegistry
  private readonly capabilities: HostCapabilities
  private readonly headless: HeadlessRuntime
  private readonly watcher: SkillWatcher
  private readonly launchTokens = new Map<string, LaunchTokenRecord>()
  private readonly slots = new Map<string, PageRuntimeSlot>()
  private readonly devBuildCache = new Map<string, { sha: string; dir: string }>()
  private readonly liveOverrides = new Map<string, { sha: string; dir: string }>()
  private readonly sseListeners = new Set<(event: ShellEvent) => void>()
  private readonly sseCleanups = new Set<() => void>()
  private readonly pendingPermissions: PendingPermissionAlert[] = []
  private server: Server<WsSocketData> | null = null
  private stopped = false
  private startedAt = 0
  private lastCpuUsage = process.cpuUsage()
  private lastCpuAt = performance.now()
  private lastCpuPercent = 0
  private rpcSeq = 0

  constructor(options: SurfaceDaemonOptions = {}) {
    this.paths = resolveSurfaceHome(options.home)
    this.requestedPort = resolveDaemonPort(options.port)
    this.defaultProjectDir = resolve(options.defaultProjectDir ?? process.cwd())
    this.watchEnabled = options.watchSkills ?? true
    this.mode = options.runMode ?? detectRunMode()
    this.customServiceManager = options.serviceManager ?? null
    this.onRestart = options.onRestart
    this.token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "")
    this.bootId = crypto.randomUUID().replace(/-/g, "").slice(0, 12)

    this.saves = options.saveStore ?? new FileSaveStore(this.paths)
    this.permissions = options.permissionStore ?? new FilePermissionStore(this.paths)
    this.settings = options.settingsStore ?? new FileSettingsStore(this.paths)
    this.projects = options.projectStore ?? new FileProjectStore(this.paths)
    this.audit = options.auditLog ?? new FileAuditLog(this.paths)
    this.registry = options.skillRegistry ?? new FileSkillRegistry(this.paths.globalSkillsDir)
    this.capabilities = options.hostCapabilities ?? new DaemonHostCapabilities(
      this.permissions,
      this.audit,
      (alert) => this.recordPermissionAlert(alert),
    )
    this.headless = options.headlessRuntime ?? new CompositeHeadlessRuntime(
      new LightpandaRuntime(),
      new WorkerHeadlessRuntime(),
    )
    this.watcher = new SkillWatcher((skillName) => {
      void this.handleWatchedSkillChange(skillName)
    })
  }

  get port(): number {
    return this.server?.port ?? this.requestedPort
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.port}`
  }

  getPageRuntime(pageId: string): "closed" | "headless" | "browser" {
    return this.pages.get(pageId)?.runtime ?? "closed"
  }

  private emitShellEvent(type: ShellEventKind, payload?: unknown): void {
    const event: ShellEvent = {
      type,
      at: new Date().toISOString(),
      ...(payload !== undefined ? { payload } : {}),
    }

    for (const listener of this.sseListeners) {
      try {
        listener(event)
      } catch {
        // Ignore dead stream listeners
      }
    }
  }

  private recordPermissionAlert(alert: PendingPermissionAlert): void {
    const idx = this.pendingPermissions.findIndex(
      (a) => a.skill === alert.skill && a.capability === alert.capability,
    )

    if (idx >= 0) {
      this.pendingPermissions[idx] = alert
    } else {
      this.pendingPermissions.push(alert)
    }
    this.emitShellEvent("permission_denied", alert)
  }

  private clearPermissionAlerts(skill: string): void {
    for (let i = this.pendingPermissions.length - 1; i >= 0; i -= 1) {
      if (this.pendingPermissions[i]?.skill === skill) {
        this.pendingPermissions.splice(i, 1)
      }
    }
  }

  private async appendAudit(event: AuditEvent): Promise<void> {
    if (this.stopped) {
      return
    }
    await this.audit.append(event)
    this.emitShellEvent("audit_event", event)
  }

  private getOrCreateSlot(pageId: string, skill: string, projectDir: string): PageRuntimeSlot {
    const existing = this.slots.get(pageId)

    if (existing) {
      if (projectDir) {
        existing.projectDir = projectDir
      }
      this.pages.register(pageId, skill, existing.projectDir)

      return existing
    }

    this.pages.register(pageId, skill, projectDir)
    const slot: PageRuntimeSlot = {
      pageId,
      skill,
      projectDir,
      clients: new Map(),
      headlessInstance: null,
      queue: Promise.resolve(),
      loadedFromDisk: false,
      waitingLeaderResolvers: [],
      reloading: false,
    }
    this.slots.set(pageId, slot)

    return slot
  }

  private enqueue<T>(slot: PageRuntimeSlot, task: () => Promise<T>): Promise<T> {
    const next = slot.queue.then(task, task)
    slot.queue = next.then(() => undefined, () => undefined)

    return next
  }

  private nextRpcId(prefix: string): string {
    this.rpcSeq += 1

    return `${prefix}-${this.rpcSeq}`
  }

  private mintLaunchToken(pageId: string, skill: string, projectDir: string, headless: boolean): string {
    const token = crypto.randomUUID().replace(/-/g, "")
    this.launchTokens.set(token, {
      token,
      pageId,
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

  private getLeaderClient(slot: PageRuntimeSlot): ConnectedClient | null {
    const snap = this.pages.get(slot.pageId)

    if (!snap?.leaderClientId) {
      return null
    }

    return slot.clients.get(snap.leaderClientId) ?? null
  }

  private async hydrateGenFromDisk(slot: PageRuntimeSlot): Promise<SaveEnvelope | null> {
    const saved = await this.saves.load(slot.pageId)

    if (!slot.loadedFromDisk) {
      slot.loadedFromDisk = true
      if (saved) {
        this.pages.setGen(slot.pageId, saved.gen)
      }
    }

    return saved
  }

  private async persistCheckpoint(slot: PageRuntimeSlot, leader: ConnectedClient, gen: number): Promise<void> {
    const state = await this.callClient<unknown>(leader, (id) => ({ type: "vm_dump", id }))
    const envelope: SaveEnvelope = {
      schemaVersion: 1,
      pageId: slot.pageId,
      skill: slot.skill,
      projectDir: slot.projectDir,
      gen,
      savedAt: new Date().toISOString(),
      state,
    }
    await this.saves.save(envelope)
  }

  private async resolveSkillForRuntime(projectDir: string, skillName: string): Promise<DiscoveredSkill | null> {
    const discovered = await this.registry.find(projectDir, skillName)

    if (!discovered) {
      return null
    }

    if (this.watchEnabled) {
      this.watcher.watchSkill(discovered)
    }

    const override = this.liveOverrides.get(discovered.dir)

    if (override) {
      return {
        ...discovered,
        distDir: override.dir,
        mode: "dev",
        bundleSha256: override.sha,
      }
    }

    return discovered
  }

  private async ensureLeader(slot: PageRuntimeSlot, skill: DiscoveredSkill): Promise<ConnectedClient> {
    const existing = this.getLeaderClient(slot)

    if (existing) {
      await existing.readyPromise

      return existing
    }

    const saved = await this.hydrateGenFromDisk(slot)
    const launchToken = this.mintLaunchToken(slot.pageId, slot.skill, slot.projectDir, true)
    const pageUrl = `http://${skill.name}.${slot.pageId}.localhost:${this.port}/`
    const rpcUrl = `ws://127.0.0.1:${this.port}/__surface/rpc?token=${encodeURIComponent(launchToken)}&skill=${encodeURIComponent(skill.name)}&pageId=${encodeURIComponent(slot.pageId)}`

    const leaderConnected = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for headless VM for ${skill.name} (${slot.pageId}) to connect`))
      }, 10_000)

      slot.waitingLeaderResolvers.push(() => {
        clearTimeout(timer)
        resolve()
      })
    })

    const serveDir = await this.resolveServeDir(skill)
    const entryBundleCode = await loadHeadlessBundleFromDir(serveDir).catch(() => undefined)

    const instance = await this.headless.launch({
      pageId: slot.pageId,
      skill,
      pageUrl,
      rpcUrl,
      launchToken,
      ...(entryBundleCode !== undefined ? { entryBundleCode } : {}),
    })
    slot.headlessInstance = instance

    await leaderConnected
    const leader = this.getLeaderClient(slot)

    if (!leader) {
      throw new Error(`Headless VM for ${skill.name} (${slot.pageId}) connected without acquiring page`)
    }

    await leader.readyPromise

    if (saved) {
      await this.callClient(leader, (id) => ({ type: "vm_load", id, snapshot: saved.state }))
    }

    return leader
  }

  private async pushViewToFollowers(slot: PageRuntimeSlot, gen: number, view: ViewSnapshot, excludeClientId?: string): Promise<void> {
    for (const client of slot.clients.values()) {
      if (client.role === "browser" && client.clientId !== excludeClientId) {
        this.sendToClient(client, { type: "view_push", gen, view })
      }
    }
  }

  private async handleWsHello(client: ConnectedClient, data: WsSocketData, steal: boolean): Promise<void> {
    const slot = this.getOrCreateSlot(data.pageId, data.skill, data.projectDir)

    if (client.role === "headless") {
      const saved = await this.hydrateGenFromDisk(slot)
      const currentSnap = this.pages.get(slot.pageId)

      if (currentSnap && currentSnap.state === "CLOSED") {
        const woke = this.pages.wakeHeadless(slot.pageId, client.clientId)

        if (woke.effect) {
          await this.appendAudit({
            ts: new Date().toISOString(),
            pageId: slot.pageId,
            skill: slot.skill,
            actor: "system",
            kind: "page",
            from: woke.effect.from,
            to: woke.effect.to,
            reason: woke.effect.reason,
          })
          this.emitShellEvent("pages_changed", { pageId: slot.pageId })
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
        this.sendToClient(client, { type: "lease_demoted", reason: "browser holds page" })
      }

      return
    }

    await this.enqueue(slot, async () => {
      const saved = await this.hydrateGenFromDisk(slot)
      const currentSnap = this.pages.get(slot.pageId)
      let latestSnapshot: SaveEnvelope | null = saved

      if (currentSnap && currentSnap.state === "HEADLESS") {
        const headlessClient = this.getLeaderClient(slot)

        if (headlessClient) {
          try {
            await headlessClient.readyPromise
            await this.persistCheckpoint(slot, headlessClient, currentSnap.gen)
            latestSnapshot = await this.saves.load(slot.pageId)
          } catch {
            // Fall back to last write-through save.json
          }
          try {
            headlessClient.ws.close(1000, "promoted to browser")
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
      } else if (currentSnap && currentSnap.state === "BROWSER" && steal) {
        const priorLeader = this.getLeaderClient(slot)

        if (priorLeader && priorLeader.clientId !== client.clientId) {
          try {
            await this.persistCheckpoint(slot, priorLeader, currentSnap.gen)
            latestSnapshot = await this.saves.load(slot.pageId)
          } catch {
            // Use last write-through save
          }
          this.sendToClient(priorLeader, { type: "lease_demoted", reason: "taken over by another tab" })
        }
      }

      const isReloadReconnect = slot.reloading
      slot.reloading = false
      const connected = this.pages.connectBrowser(slot.pageId, client.clientId, steal, !isReloadReconnect)

      if (connected.effect) {
        await this.appendAudit({
          ts: new Date().toISOString(),
          pageId: slot.pageId,
          skill: slot.skill,
          actor: "person",
          kind: "page",
          from: connected.effect.from,
          to: connected.effect.to,
          reason: connected.effect.reason,
        })
        this.emitShellEvent("pages_changed", { pageId: slot.pageId })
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
    if (this.stopped) {
      return
    }
    const slot = this.slots.get(data.pageId)

    if (!slot) {
      return
    }

    for (const pending of client.pending.values()) {
      pending.reject(new Error(`Client ${client.clientId} disconnected`))
    }
    client.pending.clear()
    slot.clients.delete(client.clientId)

    await this.enqueue(slot, async () => {
      const disconnected = this.pages.disconnectClient(
        slot.pageId,
        client.clientId,
        slot.reloading ? "reload" : "tab_close",
        !slot.reloading,
      )

      if (disconnected.effect) {
        await this.appendAudit({
          ts: new Date().toISOString(),
          pageId: slot.pageId,
          skill: slot.skill,
          actor: client.role === "browser" ? "person" : "system",
          kind: "page",
          from: disconnected.effect.from,
          to: disconnected.effect.to,
          reason: disconnected.effect.reason,
        })
        this.emitShellEvent("pages_changed", { pageId: slot.pageId })

        if (disconnected.effect.promoteClientId && disconnected.snapshot) {
          const promoted = slot.clients.get(disconnected.effect.promoteClientId)

          if (promoted) {
            const saved = await this.saves.load(slot.pageId)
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
        await this.capabilities.closeWatches?.(slot.pageId)
      }
    })
  }

  private async handleSyscall(
    client: ConnectedClient,
    data: WsSocketData,
    msg: Extract<RpcClientToDaemon, { type: "syscall" }>,
  ): Promise<void> {
    const skill = await this.resolveSkillForRuntime(data.projectDir, data.skill)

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
        pageId: data.pageId,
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
    const slot = this.getOrCreateSlot(data.pageId, data.skill, data.projectDir)

    await this.enqueue(slot, async () => {
      const start = performance.now()
      const leader = this.getLeaderClient(slot)

      if (!leader) {
        this.sendToClient(client, {
          type: "error",
          error: { code: ERROR_CODES.E_LEASE_LOST, message: "no active leader for page" },
        })

        return
      }

      await leader.readyPromise
      const genBefore = this.pages.get(slot.pageId)?.gen ?? 0
      const result = await this.callClient<ActResult>(leader, (id) => ({
        type: "vm_act",
        id,
        handle: msg.handle,
        payload: msg.payload,
      }))

      if (!result.ok) {
        await this.appendAudit({
          ts: new Date().toISOString(),
          pageId: slot.pageId,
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
      const genAfter = quiet ? genBefore : this.pages.advanceGen(slot.pageId)

      if (!quiet) {
        await this.persistCheckpoint(slot, leader, genAfter)
        this.emitShellEvent("pages_changed", { pageId: slot.pageId })
      }

      const route = result.route ?? msg.route ?? "/"
      this.pages.setRoute(slot.pageId, route)
      const view = await this.callClient<ViewSnapshot>(leader, (id) => ({ type: "vm_view", id, route }))

      await this.appendAudit({
        ts: new Date().toISOString(),
        pageId: slot.pageId,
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
    const slot = this.getOrCreateSlot(data.pageId, data.skill, data.projectDir)

    await this.enqueue(slot, async () => {
      const leader = this.getLeaderClient(slot)

      if (!leader) {
        return
      }
      await leader.readyPromise
      const gen = this.pages.get(slot.pageId)?.gen ?? 0
      this.pages.setRoute(slot.pageId, msg.route)
      const view = await this.callClient<ViewSnapshot>(leader, (id) => ({ type: "vm_view", id, route: msg.route }))
      this.sendToClient(client, { type: "person_view_result", id: msg.id, gen, view })
    })
  }

  private async handleStateFlush(data: WsSocketData, state: unknown): Promise<void> {
    const snap = this.pages.get(data.pageId)
    await this.saves.save({
      schemaVersion: 1,
      pageId: data.pageId,
      skill: data.skill,
      projectDir: data.projectDir,
      gen: snap?.gen ?? 0,
      savedAt: new Date().toISOString(),
      state,
    })
  }

  private async resolvePageSlot(pageId: string): Promise<{ slot: PageRuntimeSlot; skill: DiscoveredSkill }> {
    const existing = this.slots.get(pageId)

    if (existing) {
      const skill = await this.resolveSkillForRuntime(existing.projectDir, existing.skill)

      if (!skill) {
        throw new Error(`Skill "${existing.skill}" for page "${pageId}" not found`)
      }

      return { slot: existing, skill }
    }

    const saved = await this.saves.load(pageId)

    if (!saved) {
      throw new Error(`Page "${pageId}" not found (run "baba pages" or "baba open <skill>")`)
    }

    const skill = await this.resolveSkillForRuntime(saved.projectDir || this.defaultProjectDir, saved.skill)

    if (!skill) {
      throw new Error(`Skill "${saved.skill}" for saved page "${pageId}" not found`)
    }

    const slot = this.getOrCreateSlot(pageId, saved.skill, saved.projectDir || this.defaultProjectDir)
    this.pages.setGen(pageId, saved.gen)
    slot.loadedFromDisk = true

    return { slot, skill }
  }

  async openPage(req: ApiOpenPageRequest): Promise<ApiOpenPageResponse> {
    const projectDir = resolve(req.projectDir ?? this.defaultProjectDir)
    const skill = await this.resolveSkillForRuntime(projectDir, req.skill)

    if (!skill) {
      throw new Error(`Skill "${req.skill}" not found in ${projectDir}`)
    }

    const pageId = req.pageId ?? generatePageId()

    if (!isValidSlug(pageId)) {
      throw new Error(`Invalid pageId "${pageId}"`)
    }

    const saved = await this.saves.load(pageId)
    const resumed = saved !== null
    const slot = this.getOrCreateSlot(pageId, skill.name, projectDir)

    if (saved) {
      this.pages.setGen(pageId, saved.gen)
      slot.loadedFromDisk = true
    }

    if (req.headless) {
      await this.enqueue(slot, async () => {
        await this.ensureLeader(slot, skill)
      })
    }

    const snap = this.pages.get(pageId)!
    this.emitShellEvent("pages_changed", { pageId })

    return {
      pageId,
      skill: skill.name,
      runtime: snap.runtime,
      gen: snap.gen,
      url: `http://${skill.name}.${pageId}.localhost:${this.port}/`,
      shellUrl: `http://localhost:${this.port}/pages/${encodeURIComponent(pageId)}`,
      resumed,
    }
  }

  async closePage(req: ApiClosePageRequest): Promise<ApiClosePageResponse> {
    const slot = this.slots.get(req.pageId)
    const snap = this.pages.get(req.pageId)

    if (!slot || !snap) {
      const saved = await this.saves.load(req.pageId)

      if (!saved) {
        throw new Error(`Page "${req.pageId}" not found`)
      }

      return { ok: true, pageId: req.pageId, gen: saved.gen, saved: true }
    }

    return this.enqueue(slot, async () => {
      const currentGen = this.pages.get(req.pageId)?.gen ?? 0
      const leader = this.getLeaderClient(slot)
      let saved = false

      if (leader) {
        try {
          await this.persistCheckpoint(slot, leader, currentGen)
          saved = true
        } catch {
          // Best-effort checkpoint; write-through already persisted on last gen++
        }
      }

      if (slot.headlessInstance) {
        const toStop = slot.headlessInstance
        slot.headlessInstance = null
        await toStop.stop().catch(() => {})
      }

      for (const client of slot.clients.values()) {
        try {
          client.ws.close(1000, "page closed")
        } catch {
          // Ignore
        }
      }
      slot.clients.clear()
      await this.capabilities.closeWatches?.(req.pageId)

      const closed = this.pages.closePage(req.pageId, "close")

      if (closed.effect) {
        await this.appendAudit({
          ts: new Date().toISOString(),
          pageId: req.pageId,
          skill: slot.skill,
          actor: "system",
          kind: "page",
          from: closed.effect.from,
          to: closed.effect.to,
          reason: "close",
        })
      }

      this.emitShellEvent("pages_changed", { pageId: req.pageId })

      return {
        ok: true,
        pageId: req.pageId,
        gen: currentGen,
        saved: saved || (await this.saves.load(req.pageId)) !== null,
      }
    })
  }

  async deletePage(pageId: string): Promise<{ readonly ok: true; readonly pageId: string; readonly removed: boolean }> {
    const slot = this.slots.get(pageId)

    if (slot) {
      await this.enqueue(slot, async () => {
        if (slot.headlessInstance) {
          const toStop = slot.headlessInstance
          slot.headlessInstance = null
          await toStop.stop().catch(() => {})
        }
        for (const client of slot.clients.values()) {
          try {
            client.ws.close(1000, "page deleted")
          } catch {
            // Ignore
          }
        }
        slot.clients.clear()
        await this.capabilities.closeWatches?.(pageId)
      })
      this.slots.delete(pageId)
    }

    const hadSave = (await this.saves.load(pageId)) !== null
    await this.saves.remove?.(pageId)
    const hadPage = this.pages.remove(pageId)
    this.emitShellEvent("pages_changed", { pageId })
    this.emitShellEvent("projects_changed", { pageId })

    return { ok: true, pageId, removed: hadSave || hadPage || Boolean(slot) }
  }

  private async rebuildSkillLive(skill: DiscoveredSkill): Promise<{ dir: string; sha: string }> {
    const outDir = join(this.paths.root, ".live-cache", skill.name)
    await buildSkillBundleToDir(skill.dir, outDir)
    const sha = `dev:${await hashDirectory(outDir)}`
    this.liveOverrides.set(skill.dir, { dir: outDir, sha })
    this.devBuildCache.set(skill.dir, { dir: outDir, sha })

    return { dir: outDir, sha }
  }

  async reloadPage(req: ApiReloadPageRequest): Promise<ApiReloadPageResponse> {
    const { slot, skill } = await this.resolvePageSlot(req.pageId)

    return this.enqueue(slot, async () => {
      const rebuilt = await this.rebuildSkillLive(skill)
      const currentSnap = this.pages.get(slot.pageId)
      const gen = currentSnap?.gen ?? 0
      const leader = this.getLeaderClient(slot)

      if (leader) {
        try {
          await leader.readyPromise
          await this.persistCheckpoint(slot, leader, gen)
        } catch {
          // Use latest write-through save
        }
      }

      if (currentSnap?.state === "HEADLESS") {
        if (slot.headlessInstance) {
          const toStop = slot.headlessInstance
          slot.headlessInstance = null
          await toStop.stop().catch(() => {})
        }
        for (const client of slot.clients.values()) {
          try {
            client.ws.close(1000, "live reload")
          } catch {
            // Ignore
          }
        }
        slot.clients.clear()
        this.pages.closePage(slot.pageId, "reload")
        const updatedSkill = await this.resolveSkillForRuntime(slot.projectDir, slot.skill)

        if (updatedSkill) {
          await this.ensureLeader(slot, updatedSkill)
        }
      } else if (currentSnap?.state === "BROWSER") {
        slot.reloading = true
        for (const client of slot.clients.values()) {
          this.sendToClient(client, { type: "reload", bundleSha256: rebuilt.sha, gen })
        }
      }

      this.pages.noteReload(slot.pageId)
      await this.appendAudit({
        ts: new Date().toISOString(),
        pageId: slot.pageId,
        skill: slot.skill,
        actor: "system",
        kind: "page",
        from: currentSnap?.state ?? "CLOSED",
        to: currentSnap?.state ?? "CLOSED",
        reason: "reload",
      })
      this.emitShellEvent("page_reloaded", {
        pageId: slot.pageId,
        skill: slot.skill,
        gen,
        bundleSha256: rebuilt.sha,
      })

      return {
        ok: true,
        pageId: slot.pageId,
        skill: slot.skill,
        gen,
        bundleSha256: rebuilt.sha,
      }
    })
  }

  private async handleWatchedSkillChange(skillName: string): Promise<void> {
    const active = this.pages.findBySkill(skillName, false)

    if (active.length === 0) {
      const skill = await this.registry.find(this.defaultProjectDir, skillName)

      if (skill) {
        await this.rebuildSkillLive(skill).catch(() => {})
        this.emitShellEvent("skills_changed", { skill: skillName })
      }

      return
    }

    for (const page of active) {
      await this.reloadPage({ pageId: page.pageId }).catch(() => {})
    }
  }

  async performView(req: ApiViewRequest): Promise<ApiViewResponse> {
    const { slot, skill } = await this.resolvePageSlot(req.pageId)

    return this.enqueue(slot, async () => {
      const start = performance.now()
      const leader = await this.ensureLeader(slot, skill)
      const route = req.route || "/"
      const snapshot = await this.callClient<ViewSnapshot>(leader, (id) => ({ type: "vm_view", id, route }))
      const gen = this.pages.get(slot.pageId)?.gen ?? 0
      this.pages.setRoute(slot.pageId, snapshot.route)
      const read = this.cursors.read(slot.pageId, snapshot, gen, req.full ?? false)
      const notices = this.pages.drainNotices()

      await this.appendAudit({
        ts: new Date().toISOString(),
        pageId: slot.pageId,
        skill: slot.skill,
        actor: "agent",
        kind: "view",
        route: snapshot.route,
        gen,
        viewBytes: byteLength(snapshot),
        diffBytes: byteLength(read),
        latencyMs: Math.round(performance.now() - start),
      })

      return {
        pageId: slot.pageId,
        skill: slot.skill,
        notices,
        result: read,
      }
    })
  }

  async performAct(req: ApiActRequest): Promise<ApiActResponse> {
    const { slot, skill } = await this.resolvePageSlot(req.pageId)

    return this.enqueue(slot, async () => {
      const start = performance.now()
      const leader = await this.ensureLeader(slot, skill)
      const currentGen = this.pages.get(slot.pageId)?.gen ?? 0
      const genCheck = checkGen(req.gen, currentGen)
      const notices = this.pages.drainNotices()

      if (!genCheck.ok) {
        const route = req.route ?? "/"
        const latestView = await this.callClient<ViewSnapshot>(leader, (id) => ({ type: "vm_view", id, route }))
        const diff = this.cursors.diffAgainstCursor(slot.pageId, latestView)

        await this.appendAudit({
          ts: new Date().toISOString(),
          pageId: slot.pageId,
          skill: slot.skill,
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
          pageId: slot.pageId,
          skill: slot.skill,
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
        await this.appendAudit({
          ts: new Date().toISOString(),
          pageId: slot.pageId,
          skill: slot.skill,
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
          pageId: slot.pageId,
          skill: slot.skill,
          gen: currentGen,
          reason: result.reason,
          notices,
        }
      }

      const quiet = result.quiet ?? false
      const genAfter = quiet ? currentGen : this.pages.advanceGen(slot.pageId)

      if (!quiet) {
        await this.persistCheckpoint(slot, leader, genAfter)
        this.emitShellEvent("pages_changed", { pageId: slot.pageId })
      }

      const targetRoute = result.route ?? req.route ?? "/"
      this.pages.setRoute(slot.pageId, targetRoute)
      const updatedView = await this.callClient<ViewSnapshot>(leader, (id) => ({
        type: "vm_view",
        id,
        route: targetRoute,
      }))
      const read = this.cursors.read(slot.pageId, updatedView, genAfter, false)

      await this.appendAudit({
        ts: new Date().toISOString(),
        pageId: slot.pageId,
        skill: slot.skill,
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
        pageId: slot.pageId,
        skill: slot.skill,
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
    const allNotices: PageNotice[] = []
    const expectedGenByPage = new Map<string, number>()

    if (req.startGen !== undefined && req.steps.length > 0 && req.steps[0]) {
      expectedGenByPage.set(req.steps[0].pageId, req.startGen)
    }

    let ok = true

    for (let i = 0; i < req.steps.length; i += 1) {
      const step = req.steps[i]!

      try {
        if (step.kind === "view") {
          const res = await this.performView({
            pageId: step.pageId,
            route: step.route,
            full: step.full,
          })
          allNotices.push(...res.notices)
          expectedGenByPage.set(step.pageId, res.result.gen)
          results.push({
            index: i,
            step,
            ok: true,
            status: 200,
            gen: res.result.gen,
            view: res.result,
          })
        } else {
          let expectedGen = expectedGenByPage.get(step.pageId)

          if (expectedGen === undefined) {
            if (req.startGen !== undefined) {
              expectedGen = req.startGen
            } else {
              expectedGen = this.pages.get(step.pageId)?.gen ?? (await this.saves.load(step.pageId))?.gen ?? 0
            }
          }

          const res = await this.performAct({
            pageId: step.pageId,
            handle: step.handle,
            payload: step.payload,
            gen: expectedGen,
            ...(step.route ? { route: step.route } : {}),
          })
          allNotices.push(...res.notices)

          if (res.ok) {
            expectedGenByPage.set(step.pageId, res.gen)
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
      ok,
      notices: allNotices,
      results,
    }
  }

  async listSkills(projectDir: string): Promise<ApiSkillsResponse> {
    const [discovered, permData] = await Promise.all([
      this.registry.discover(projectDir),
      this.permissions.load(),
    ])
    const skills: ApiSkillSummary[] = []

    for (const rawSkill of discovered) {
      const override = this.liveOverrides.get(rawSkill.dir)
      const skill = override
        ? { ...rawSkill, mode: "dev" as const, bundleSha256: override.sha }
        : rawSkill
      const grant = permData.grants[skill.name]
      let grantStatus: SkillGrantStatus = "none"

      if (grant) {
        grantStatus = grant.bundleSha256 === skill.bundleSha256 ? "granted" : "stale"
      }

      skills.push({
        name: skill.name,
        description: skill.manifest.description,
        version: skill.manifest.version,
        ...(skill.manifest.icon ? { icon: skill.manifest.icon } : {}),
        mode: skill.mode,
        hasUi: Boolean(skill.uiPath),
        bundleSha256: skill.bundleSha256,
        capabilities: skill.manifest.capabilities ?? {},
        grantStatus,
        ...(grant ? { grantedAt: grant.grantedAt, grantedSha256: grant.bundleSha256, grantedCapabilities: grant.capabilities } : {}),
      })
    }

    return { skills }
  }

  async listPages(includeClosed = false, drainNotices = true): Promise<ApiPagesResponse> {
    const savedList = await this.saves.list()
    const savedByPage = new Map<string, SaveEnvelope>()

    for (const env of savedList) {
      savedByPage.set(env.pageId, env)
    }

    const byId = new Map<string, ApiPageSummary>()

    for (const snap of this.pages.list(includeClosed)) {
      byId.set(snap.pageId, {
        pageId: snap.pageId,
        skill: snap.skill,
        projectDir: snap.projectDir,
        runtime: snap.runtime,
        gen: snap.gen,
        route: snap.route,
        url: `http://${snap.skill}.${snap.pageId}.localhost:${this.port}/`,
        shellUrl: `http://localhost:${this.port}/pages/${encodeURIComponent(snap.pageId)}`,
        updatedAt: snap.updatedAt,
        hasSave: savedByPage.has(snap.pageId),
      })
    }

    if (includeClosed) {
      for (const env of savedList) {
        if (!byId.has(env.pageId)) {
          byId.set(env.pageId, {
            pageId: env.pageId,
            skill: env.skill,
            projectDir: env.projectDir,
            runtime: "closed",
            gen: env.gen,
            route: "/",
            url: `http://${env.skill}.${env.pageId}.localhost:${this.port}/`,
            shellUrl: `http://localhost:${this.port}/pages/${encodeURIComponent(env.pageId)}`,
            updatedAt: env.savedAt,
            hasSave: true,
          })
        }
      }
    }

    const pages = [...byId.values()].sort(
      (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.pageId.localeCompare(b.pageId),
    )
    const notices = drainNotices ? this.pages.drainNotices() : this.pages.peekNotices()

    return { notices, pages }
  }

  async permitSkill(req: ApiPermitRequest): Promise<ApiPermitResponse> {
    const projectDir = resolve(req.projectDir ?? this.defaultProjectDir)
    const skill = await this.resolveSkillForRuntime(projectDir, req.skill)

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

    this.clearPermissionAlerts(skill.name)
    this.emitShellEvent("permissions_changed", { skill: skill.name })

    return {
      skill: skill.name,
      bundleSha256: skill.bundleSha256,
      mode: skill.mode,
      capabilities,
      grantedAt,
    }
  }

  async revokeSkill(req: ApiRevokeRequest): Promise<ApiRevokeResponse> {
    await this.permissions.revokeGrant(req.skill)
    this.emitShellEvent("permissions_changed", { skill: req.skill })

    return { ok: true, skill: req.skill }
  }

  async listPermissions(projectDir: string): Promise<ApiPermissionsResponse> {
    const { skills } = await this.listSkills(projectDir)

    return {
      skills,
      pending: [...this.pendingPermissions],
    }
  }

  async readAudit(pageId?: string): Promise<ApiAuditResponse> {
    const [events, permissions] = await Promise.all([
      this.audit.read(pageId),
      this.permissions.load(),
    ])
    const report = analyzeAuditEvents(events, { permissions })

    return {
      ...(pageId ? { pageId } : {}),
      events,
      report,
    }
  }

  async getSettings(): Promise<ShellSettings> {
    return this.settings.load()
  }

  async previewSettings(patch: ShellSettingsPatch): Promise<ShellSettings> {
    const current = await this.settings.load()
    const merged: ShellSettings = { ...current, ...patch }

    for (const slot of this.slots.values()) {
      for (const client of slot.clients.values()) {
        if (client.role === "browser") {
          this.sendToClient(client, { type: "appearance_push", settings: merged })
        }
      }
    }

    return merged
  }

  async updateSettings(patch: ShellSettingsPatch): Promise<ShellSettings> {
    const next = await this.settings.patch(patch)

    for (const slot of this.slots.values()) {
      for (const client of slot.clients.values()) {
        if (client.role === "browser") {
          this.sendToClient(client, { type: "appearance_push", settings: next })
        }
      }
    }
    this.emitShellEvent("settings_changed", next)

    return next
  }

  private createOsServiceManager(beforeStart?: () => Promise<void>): OsHostServiceManager {
    return new OsHostServiceManager({
      bun: process.execPath,
      entry: DAEMON_ENTRY,
      surfaceHome: this.paths.root,
      port: this.port,
      projectDir: this.defaultProjectDir,
      ...(beforeStart ? { beforeStart } : {}),
    })
  }

  private getServiceManager(): HostServiceManager {
    return this.customServiceManager ?? this.createOsServiceManager()
  }

  private sampleHealth(): HostHealth {
    const now = performance.now()
    const elapsedMs = now - this.lastCpuAt

    if (elapsedMs >= 200) {
      const diff = process.cpuUsage(this.lastCpuUsage)
      const cpuMs = (diff.user + diff.system) / 1000
      this.lastCpuPercent = Math.min(100, Math.max(0, Number(((cpuMs / elapsedMs) * 100).toFixed(1))))
      this.lastCpuUsage = process.cpuUsage()
      this.lastCpuAt = now
    }

    const mem = process.memoryUsage()
    const snapshots = this.pages.list()
    let browserPages = 0
    let headlessPages = 0

    for (const snap of snapshots) {
      if (snap.runtime === "browser") {
        browserPages += 1
      } else if (snap.runtime === "headless") {
        headlessPages += 1
      }
    }

    return {
      status: this.server ? "healthy" : "degraded",
      rssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed,
      heapTotalBytes: mem.heapTotal,
      cpuPercent: this.lastCpuPercent,
      openPages: browserPages + headlessPages,
      browserPages,
      headlessPages,
      sseClients: this.sseListeners.size,
      pendingPermissions: this.pendingPermissions.length,
    }
  }

  private async touchProjectIfDir(dir: string, name?: string): Promise<void> {
    try {
      const normalized = resolve(dir)
      const info = await stat(normalized)

      if (!info.isDirectory()) {
        return
      }
      const existing = await this.projects.getByPath(normalized)
      await this.projects.touch(normalized, name)

      if (!existing) {
        this.emitShellEvent("projects_changed", { path: normalized })
      }
    } catch {
      // Non-existent path is not registered
    }
  }

  private async resolveRequestProjectDir(url: URL): Promise<string> {
    const slug = url.searchParams.get("project")?.trim()

    if (slug) {
      const found = await this.projects.getBySlug(slug)

      if (found) {
        return found.path
      }
    }

    const explicitDir = url.searchParams.get("projectDir")?.trim()

    if (explicitDir) {
      const resolvedDir = resolve(explicitDir)
      await this.touchProjectIfDir(resolvedDir)

      return resolvedDir
    }

    return this.defaultProjectDir
  }

  async listProjects(): Promise<ApiProjectsResponse> {
    const records = await this.projects.list()
    const saved = await this.saves.list()
    const live = this.pages.list()
    const summaries: ApiProjectSummary[] = []

    for (const rec of records) {
      const normalized = resolve(rec.path)
      let exists = false

      try {
        exists = (await stat(normalized)).isDirectory()
      } catch {
        exists = false
      }

      const discovered = exists ? await this.registry.discover(normalized) : []
      const openPages = live.filter((p) => p.runtime !== "closed" && resolve(p.projectDir) === normalized).length
      const savedPages = saved.filter((s) => resolve(s.projectDir) === normalized).length

      summaries.push({
        ...rec,
        exists,
        skillCount: discovered.length,
        openPages,
        savedPages,
      })
    }

    const defaultRec = records.find((r) => resolve(r.path) === resolve(this.defaultProjectDir))

    return {
      projects: summaries,
      ...(defaultRec ? { defaultProjectSlug: defaultRec.slug } : {}),
    }
  }

  async addProject(req: ApiAddProjectRequest): Promise<ApiProjectSummary> {
    const rawPath = typeof req.path === "string" ? req.path.trim() : ""

    if (!rawPath) {
      throw new Error("Project directory path is required")
    }
    const normalized = expandUserPath(rawPath, homedir())
    let isDir = false

    try {
      isDir = (await stat(normalized)).isDirectory()
    } catch {
      isDir = false
    }

    if (!isDir) {
      throw new Error(`Directory not found: ${normalized}`)
    }

    const rec = await this.projects.touch(normalized, req.name)
    this.emitShellEvent("projects_changed", { slug: rec.slug })
    const all = await this.listProjects()
    const summary = all.projects.find((p) => p.slug === rec.slug)

    return summary ?? { ...rec, exists: true, skillCount: 0, openPages: 0, savedPages: 0 }
  }

  async getStatus(): Promise<ApiStatusResponse> {
    const service = await this.getServiceManager().inspect()

    return {
      pid: process.pid,
      port: this.port,
      version: DAEMON_VERSION,
      home: this.paths.root,
      uptimeMs: Math.max(0, Date.now() - this.startedAt),
      headlessBackend: this.headless.name,
      mode: this.mode,
      service,
      health: this.sampleHealth(),
    }
  }

  private async performRestart(): Promise<void> {
    if (this.onRestart) {
      await this.onRestart()

      return
    }

    if (this.mode === "service") {
      await this.stop()
      process.exit(1)
    }

    const port = this.port
    const home = this.paths.root
    const project = this.defaultProjectDir
    await this.stop()

    const child = Bun.spawn(
      [process.execPath, DAEMON_ENTRY, "--home", home, "--port", String(port), "--project", project],
      {
        env: {
          ...process.env,
          SURFACE_HOME: home,
          SURFACE_PORT: String(port),
        },
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
      },
    )
    child.unref()
    process.exit(0)
  }

  async diagnose(pageId?: string): Promise<ApiDiagnoseResponse> {
    const res = await this.readAudit(pageId)

    return {
      ...(pageId ? { pageId } : {}),
      report: res.report,
    }
  }

  private async resolveServeDir(skill: DiscoveredSkill): Promise<string> {
    const override = this.liveOverrides.get(skill.dir)

    if (override) {
      return override.dir
    }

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

  private async servePageAsset(
    req: Request,
    skillName: string,
    pageId: string,
    url: URL,
  ): Promise<Response> {
    const existingSlot = this.slots.get(pageId)
    const saved = existingSlot ? null : await this.saves.load(pageId).catch(() => null)
    const projectDir = existingSlot?.projectDir ?? saved?.projectDir ?? this.defaultProjectDir
    const skill = await this.resolveSkillForRuntime(projectDir, skillName)

    if (!skill) {
      return new Response(`Skill "${skillName}" not found`, { status: 404 })
    }

    this.getOrCreateSlot(pageId, skillName, projectDir)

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
      headers["content-security-policy"] = `frame-ancestors http://localhost:${this.port} http://127.0.0.1:${this.port}`
      const html = await readFile(fullPath, "utf8")
      const isHeadless = url.searchParams.get("__headless") === "1"
      const providedToken = url.searchParams.get("__token")
      const launchToken = isHeadless && providedToken && this.launchTokens.has(providedToken)
        ? providedToken
        : this.mintLaunchToken(pageId, skillName, projectDir, isHeadless)
      const hostHeader = req.headers.get("host") ?? `${skillName}.${pageId}.localhost:${this.port}`
      const rpcUrl = `ws://${hostHeader}/__surface/rpc?token=${encodeURIComponent(launchToken)}`
      const settings = await this.settings.load()
      const injected = injectBootstrapIntoHtml(html, {
        headless: isHeadless,
        rpcUrl,
        launchToken,
        skill: skillName,
        pageId,
        settings,
      })
      headers["x-surface-launch-token"] = launchToken

      return new Response(injected, { status: 200, headers })
    }

    const bytes = await readFile(fullPath)

    return new Response(bytes, { status: 200, headers })
  }

  private isAuthorizedApi(req: Request, url?: URL): boolean {
    const auth = req.headers.get("authorization")

    if (auth === `Bearer ${this.token}`) {
      return true
    }

    if (url && url.pathname === "/__api/events" && url.searchParams.get("token") === this.token) {
      return true
    }

    return false
  }

  private handleEventsStream(): Response {
    const encoder = new TextEncoder()
    let cleanup = () => {}

    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        let closed = false
        const push = (event: ShellEvent) => {
          if (closed) {
            return
          }
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
          } catch {
            cleanup()
          }
        }
        const ping = () => {
          if (closed) {
            return
          }
          try {
            controller.enqueue(encoder.encode(": ping\n\n"))
          } catch {
            cleanup()
          }
        }
        const heartbeat = setInterval(ping, SSE_HEARTBEAT_MS)
        cleanup = () => {
          if (closed) {
            return
          }
          closed = true
          clearInterval(heartbeat)
          this.sseListeners.delete(push)
          this.sseCleanups.delete(cleanup)
          try {
            controller.close()
          } catch {
            // Already closed
          }
        }
        this.sseListeners.add(push)
        this.sseCleanups.add(cleanup)
        try {
          controller.enqueue(encoder.encode(": connected\n\n"))
        } catch {
          cleanup()
        }
      },
      cancel: () => {
        cleanup()
      },
    })

    return new Response(stream, {
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
    })
  }

  private async handleApiRequest(req: Request, url: URL): Promise<Response> {
    if (req.method === "GET" && url.pathname === "/__api/ping") {
      return new Response(
        JSON.stringify({ ok: true, bootId: this.bootId, version: DAEMON_VERSION }),
        {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
          },
        },
      )
    }

    if (!this.isAuthorizedApi(req, url)) {
      return jsonResponse({ error: { code: ERROR_CODES.E_UNAUTHORIZED, message: "missing or invalid daemon token" } }, 401)
    }

    if (req.method === "GET" && url.pathname === "/__api/events") {
      return this.handleEventsStream()
    }

    try {
      if (req.method === "GET" && url.pathname === "/__api/status") {
        return jsonResponse(await this.getStatus())
      }

      if (req.method === "GET" && url.pathname === "/__api/projects") {
        return jsonResponse(await this.listProjects())
      }

      if (req.method === "POST" && url.pathname === "/__api/projects") {
        const body = (await req.json()) as ApiAddProjectRequest

        return jsonResponse(await this.addProject(body))
      }

      if (req.method === "DELETE" && url.pathname.startsWith("/__api/projects/")) {
        const slug = decodeURIComponent(url.pathname.slice("/__api/projects/".length))
        const removed = await this.projects.remove(slug)

        if (!removed) {
          return jsonResponse({ error: { code: ERROR_CODES.E_NOT_FOUND, message: `project "${slug}" not found` } }, 404)
        }
        this.emitShellEvent("projects_changed", { slug })

        return jsonResponse({ ok: true, slug })
      }

      if (req.method === "GET" && url.pathname === "/__api/fs/discover") {
        const existing = await this.projects.list()
        const extraRoots = [
          this.defaultProjectDir,
          ...existing.map((p) => dirname(p.path)),
        ]

        return jsonResponse(await discoverLocalProjects({ extraRoots }))
      }

      if (req.method === "GET" && url.pathname === "/__api/fs/browse") {
        const rawPath = url.searchParams.get("path")

        return jsonResponse(await browseDirectory(rawPath))
      }

      if (req.method === "POST" && url.pathname === "/__api/fs/pick") {
        if (req.headers.get("x-baba-consent") !== "user-confirmed") {
          return jsonResponse(
            {
              error: {
                code: ERROR_CODES.E_UNAUTHORIZED,
                message: "Opening a native OS folder picker requires explicit user interaction",
              },
            },
            403,
          )
        }
        let startDir: string | undefined

        try {
          const body = (await req.json()) as { startDir?: string }
          startDir = typeof body.startDir === "string" ? body.startDir : undefined
        } catch {
          // Empty body is valid
        }

        return jsonResponse(await pickNativeFolder(startDir))
      }

      if (req.method === "GET" && url.pathname === "/__api/skills") {
        const projectDir = await this.resolveRequestProjectDir(url)

        return jsonResponse(await this.listSkills(projectDir))
      }

      if (req.method === "GET" && url.pathname === "/__api/promptware") {
        const projectDir = await this.resolveRequestProjectDir(url)
        const rawScope = url.searchParams.get("scope")
        const scope = rawScope === "project" || rawScope === "home" ? rawScope : "all"

        return jsonResponse(listPromptwareWorkspace(projectDir, this.paths.globalSkillsDir, scope))
      }

      if (req.method === "GET" && url.pathname.startsWith("/__api/promptware/")) {
        const slug = decodeURIComponent(url.pathname.slice("/__api/promptware/".length))
        const projectDir = await this.resolveRequestProjectDir(url)
        const rawScope = url.searchParams.get("scope")
        const scope = rawScope === "project" || rawScope === "home" ? rawScope : "all"
        const detail = getPromptwareSkillDetail(projectDir, slug, this.paths.globalSkillsDir, scope)

        if (!detail) {
          return jsonResponse({ error: { code: ERROR_CODES.E_NOT_FOUND, message: `skill "${slug}" not found` } }, 404)
        }

        return jsonResponse(detail)
      }

      if (req.method === "GET" && url.pathname === "/__api/pages") {
        const includeClosed = url.searchParams.get("all") === "1"
        const drain = url.searchParams.get("peek") !== "1"

        return jsonResponse(await this.listPages(includeClosed, drain))
      }

      if (req.method === "DELETE" && url.pathname.startsWith("/__api/pages/")) {
        const pageId = decodeURIComponent(url.pathname.slice("/__api/pages/".length))

        return jsonResponse(await this.deletePage(pageId))
      }

      if (req.method === "POST" && url.pathname === "/__api/open") {
        const body = (await req.json()) as ApiOpenPageRequest & { readonly project?: string }
        let resolvedDir = body.projectDir

        if (!resolvedDir && body.project) {
          const found = await this.projects.getBySlug(body.project)

          if (found) {
            resolvedDir = found.path
          }
        }
        if (resolvedDir) {
          await this.touchProjectIfDir(resolvedDir)
        }

        return jsonResponse(await this.openPage({ ...body, ...(resolvedDir ? { projectDir: resolvedDir } : {}) }))
      }

      if (req.method === "POST" && url.pathname === "/__api/close") {
        const body = (await req.json()) as ApiClosePageRequest

        return jsonResponse(await this.closePage(body))
      }

      if (req.method === "POST" && url.pathname === "/__api/reload") {
        const body = (await req.json()) as ApiReloadPageRequest

        return jsonResponse(await this.reloadPage(body))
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

      if (req.method === "GET" && url.pathname === "/__api/permissions") {
        const projectDir = await this.resolveRequestProjectDir(url)

        return jsonResponse(await this.listPermissions(projectDir))
      }

      if (req.method === "POST" && url.pathname === "/__api/permit") {
        const body = (await req.json()) as ApiPermitRequest

        return jsonResponse(await this.permitSkill(body))
      }

      if (req.method === "POST" && url.pathname === "/__api/revoke") {
        const body = (await req.json()) as ApiRevokeRequest

        return jsonResponse(await this.revokeSkill(body))
      }

      if (req.method === "GET" && url.pathname === "/__api/settings") {
        return jsonResponse(await this.getSettings())
      }

      if (req.method === "PATCH" && url.pathname === "/__api/settings") {
        const body = (await req.json()) as ShellSettingsPatch

        return jsonResponse(await this.updateSettings(body))
      }

      if (req.method === "POST" && url.pathname === "/__api/settings/preview") {
        const body = (await req.json()) as ShellSettingsPatch

        return jsonResponse(await this.previewSettings(body))
      }

      if (req.method === "POST" && url.pathname === "/__api/restart") {
        const res: ApiRestartResponse = {
          ok: true,
          mode: this.mode,
          message: this.mode === "service"
            ? "Restarting managed host daemon…"
            : "Restarting temporary host server…",
        }
        setTimeout(() => {
          void this.performRestart()
        }, 40)

        return jsonResponse(res)
      }

      if (req.method === "POST" && url.pathname === "/__api/service/install") {
        if (req.headers.get("x-baba-consent") !== "user-confirmed") {
          return jsonResponse(
            {
              error: {
                code: ERROR_CODES.E_UNAUTHORIZED,
                message: "Installing the auto-boot host daemon requires explicit user confirmation",
              },
            },
            403,
          )
        }

        if (this.customServiceManager) {
          const installed = await this.customServiceManager.install()
          const res: ApiServiceActionResponse = {
            ok: true,
            action: "install",
            unitFile: installed.unitFile,
            handingOff: false,
            service: installed.service,
          }

          return jsonResponse(res)
        }

        const pre = await this.getServiceManager().inspect()

        if (!pre.supported || !pre.unitFile) {
          return jsonResponse(
            {
              ok: false,
              action: "install",
              service: pre,
              message: "Auto-start user services are only supported on Linux (systemd) and macOS (launchd).",
            } satisfies ApiServiceActionResponse,
            400,
          )
        }

        if (this.mode === "ephemeral") {
          const handoffManager = this.createOsServiceManager(async () => {
            await this.stop()
          })
          const res: ApiServiceActionResponse = {
            ok: true,
            action: "install",
            unitFile: pre.unitFile,
            handingOff: true,
            service: { ...pre, installed: true, active: true },
            message: "Installing user service and handing off port…",
          }
          setTimeout(() => {
            void handoffManager
              .install()
              .then(() => process.exit(0))
              .catch(() => process.exit(1))
          }, 60)

          return jsonResponse(res)
        }

        const installed = await this.getServiceManager().install()
        const res: ApiServiceActionResponse = {
          ok: true,
          action: "install",
          unitFile: installed.unitFile,
          handingOff: false,
          service: installed.service,
        }

        return jsonResponse(res)
      }

      if (req.method === "POST" && url.pathname === "/__api/service/remove") {
        if (req.headers.get("x-baba-consent") !== "user-confirmed") {
          return jsonResponse(
            {
              error: {
                code: ERROR_CODES.E_UNAUTHORIZED,
                message: "Removing the auto-boot host daemon requires explicit user confirmation",
              },
            },
            403,
          )
        }

        const removed = await this.getServiceManager().remove()
        const res: ApiServiceActionResponse = {
          ok: true,
          action: "remove",
          ...(removed.unitFile ? { unitFile: removed.unitFile } : {}),
          service: removed.service,
        }

        return jsonResponse(res)
      }

      if (req.method === "GET" && url.pathname === "/__api/audit") {
        const pageId = url.searchParams.get("pageId") ?? undefined

        return jsonResponse(await this.readAudit(pageId))
      }

      if (req.method === "GET" && url.pathname === "/__api/diagnose") {
        const pageId = url.searchParams.get("pageId") ?? undefined

        return jsonResponse(await this.diagnose(pageId))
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
      idleTimeout: 0,

      async fetch(req, server): Promise<Response | undefined> {
        const url = new URL(req.url)

        if (url.pathname.startsWith("/__api/")) {
          return self.handleApiRequest(req, url)
        }

        if (url.pathname.startsWith("/__open/")) {
          const parts = url.pathname.slice("/__open/".length).split("/").filter(Boolean)
          const pageId = decodeURIComponent(parts[0] ?? "")
          const skill = decodeURIComponent(parts[1] ?? "")

          if (!isValidSlug(pageId) || !isValidSlug(skill)) {
            return new Response("Invalid pageId or skill name", { status: 400 })
          }

          return Response.redirect(`http://${skill}.${pageId}.localhost:${self.port}/`, 302)
        }

        const parsedHost = parseHostHeader(req.headers.get("host"))

        if (url.pathname === "/__surface/rpc") {
          const token = url.searchParams.get("token") ?? ""
          const record = self.launchTokens.get(token)

          if (!record) {
            return new Response("Invalid or expired launch token", { status: 401 })
          }

          if (parsedHost.kind === "page") {
            if (parsedHost.skill !== record.skill || parsedHost.pageId !== record.pageId) {
              return new Response("Launch token origin mismatch", { status: 403 })
            }
          } else {
            const qSkill = url.searchParams.get("skill")
            const qPageId = url.searchParams.get("pageId")

            if (qSkill !== record.skill || qPageId !== record.pageId) {
              return new Response("Launch token scope mismatch", { status: 403 })
            }
          }

          const clientId = `${record.headless ? "hl" : "br"}-${crypto.randomUUID().slice(0, 8)}`
          const upgraded = server.upgrade(req, {
            data: {
              clientId,
              pageId: record.pageId,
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

        if (parsedHost.kind === "shell") {
          if (url.pathname.startsWith("/__shell/")) {
            const rel = decodeURIComponent(url.pathname.slice("/__shell/".length))

            if (!rel || rel.includes("/") || rel.includes("..")) {
              return new Response("Not found", { status: 404 })
            }
            const bundle = await ensureShellBundle()
            const bytes = bundle.assets.get(rel)

            if (!bytes) {
              return new Response(`Shell asset not found: ${rel}`, { status: 404 })
            }
            const ext = extname(rel).toLowerCase()

            return new Response(bytes, {
              status: 200,
              headers: {
                "content-type": MIME_TYPES[ext] ?? "application/octet-stream",
                "cache-control": ext === ".woff2" || ext === ".woff" || ext === ".ttf"
                  ? "public, max-age=31536000, immutable"
                  : "no-store",
              },
            })
          }

          await ensureShellBundle()
          const settings = await self.getSettings()
          const html = renderShellHtml({
            port: self.port,
            token: self.token,
            bootId: self.bootId,
            projectDir: self.defaultProjectDir,
            version: DAEMON_VERSION,
            settings,
          })

          return new Response(html, {
            status: 200,
            headers: {
              "content-type": "text/html; charset=utf-8",
              "cache-control": "no-store",
            },
          })
        }

        if (parsedHost.kind === "page") {
          return self.servePageAsset(req, parsedHost.skill, parsedHost.pageId, url)
        }

        return new Response(`Invalid Host header: ${parsedHost.host}`, { status: 400 })
      },

      websocket: {
        open(ws) {
          const data = ws.data
          const slot = self.getOrCreateSlot(data.pageId, data.skill, data.projectDir)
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
          const slot = self.slots.get(data.pageId)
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
          const slot = self.slots.get(data.pageId)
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

    // Seed project registry from existing saves and (for ephemeral runs) cwd/defaultProjectDir
    const saved = await this.saves.list().catch(() => [])
    for (const s of saved) {
      if (s.projectDir) {
        await this.touchProjectIfDir(s.projectDir)
      }
    }
    if (this.mode === "ephemeral" && this.defaultProjectDir) {
      await this.touchProjectIfDir(this.defaultProjectDir)
    }

    return info
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.watcher.close()
    for (const cleanup of [...this.sseCleanups]) {
      cleanup()
    }
    this.sseCleanups.clear()
    this.sseListeners.clear()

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
      await this.capabilities.closeWatches?.(slot.pageId)
    }

    this.slots.clear()

    if (this.server) {
      this.server.stop(true)
      this.server = null
    }

    await removeDaemonInfo(this.paths)
  }
}

export { SurfaceDaemon as BabaShellHost }
