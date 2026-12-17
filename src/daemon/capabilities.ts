// Default-deny host.* capability executors with symlink-safe realpath enforcement and audit logging

import { watch as fsWatch } from "node:fs"
import { mkdir, readdir, readFile, realpath, unlink } from "node:fs/promises"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { ERROR_CODES } from "../contracts/index.ts"
import type {
  AuditLog,
  CapabilityName,
  ExecParams,
  ExecResult,
  FsReadParams,
  FsReadResult,
  FsWatchParams,
  FsWriteParams,
  FsWriteResult,
  HostCapabilities,
  HostSyscallContext,
  NetParams,
  NetResult,
  PendingPermissionAlert,
  PermissionStore,
  SurfaceErrorShape,
} from "../contracts/index.ts"
import { evaluateCapability, mergePermissionStoreData } from "../core/index.ts"
import { writeFileAtomic } from "./home.ts"

export class CapabilityDeniedError extends Error {
  readonly shape: SurfaceErrorShape

  constructor(shape: SurfaceErrorShape) {
    super(shape.message)
    this.name = "CapabilityDeniedError"
    this.shape = shape
  }
}

async function resolveCanonicalPath(targetPath: string, workspaceRoot: string): Promise<{ resolved: string; canonical: string }> {
  const resolved = isAbsolute(targetPath) ? resolve(targetPath) : resolve(workspaceRoot, targetPath)

  try {
    const canonical = await realpath(resolved)

    return { resolved, canonical }
  } catch {
    // Walk upward until an existing ancestor is found, then canonicalize that ancestor
    let cursor = resolved
    const missingSegments: string[] = []

    while (true) {
      const parent = dirname(cursor)

      if (parent === cursor) {
        return { resolved, canonical: resolved }
      }
      missingSegments.unshift(cursor.slice(parent.length).replace(/^\/+/, ""))
      cursor = parent

      try {
        const canonicalParent = await realpath(cursor)

        return { resolved, canonical: join(canonicalParent, ...missingSegments) }
      } catch {
        // Keep walking up
      }
    }
  }
}

function sanitizeTarget(method: CapabilityName, params: unknown): string {
  if (typeof params !== "object" || params === null) {
    return ""
  }
  const obj = params as Record<string, unknown>

  if (method === "host.fs.read" || method === "host.fs.write" || method === "host.fs.watch") {
    return typeof obj.path === "string" ? obj.path : ""
  }
  if (method === "host.exec") {
    return typeof obj.command === "string" ? obj.command : ""
  }
  if (method === "host.net") {
    if (typeof obj.url === "string") {
      try {
        const u = new URL(obj.url)

        return `${u.origin}${u.pathname}`
      } catch {
        return obj.url
      }
    }
  }

  return ""
}

export class DaemonHostCapabilities implements HostCapabilities {
  private readonly permissions: PermissionStore
  private readonly audit: AuditLog
  private readonly onDenied?: (alert: PendingPermissionAlert) => void
  private readonly watches = new Map<string, Array<{ watchId: string; close: () => void }>>()
  private watchSeq = 0

  constructor(
    permissions: PermissionStore,
    audit: AuditLog,
    onDenied?: (alert: PendingPermissionAlert) => void,
  ) {
    this.permissions = permissions
    this.audit = audit
    this.onDenied = onDenied
  }

  async closeWatches(pageId: string): Promise<void> {
    const list = this.watches.get(pageId)

    if (!list) {
      return
    }
    for (const item of list) {
      item.close()
    }
    this.watches.delete(pageId)
  }

  async execute(method: CapabilityName, params: unknown, ctx: HostSyscallContext): Promise<unknown> {
    const start = performance.now()
    const target = sanitizeTarget(method, params)
    const canonicalWorkspace = await realpath(ctx.workspaceRoot).catch(() => resolve(ctx.workspaceRoot))
    const store = this.permissions.loadLayer
      ? mergePermissionStoreData(ctx.skill.source, {
          user: await this.permissions.loadLayer("user"),
          ...(ctx.skill.source === "project"
            ? {
                project: await this.permissions.loadLayer("project", canonicalWorkspace),
                local: await this.permissions.loadLayer("local", canonicalWorkspace),
              }
            : {}),
        })
      : await this.permissions.load()

    let targetPath: string | undefined
    let canonicalTargetPath: string | undefined
    let command: string | undefined
    let cwd: string | undefined
    let canonicalCwd: string | undefined
    let netUrl: string | undefined

    if (method === "host.fs.read" || method === "host.fs.write" || method === "host.fs.watch") {
      const p = params as { path?: unknown } | null
      if (typeof p?.path === "string" && p.path.length > 0) {
        const resolved = await resolveCanonicalPath(p.path, canonicalWorkspace)
        targetPath = resolved.resolved
        canonicalTargetPath = resolved.canonical
      }
    } else if (method === "host.exec") {
      const p = params as ExecParams | null
      if (typeof p?.command === "string") {
        command = p.command
      }
      if (typeof p?.cwd === "string" && p.cwd.length > 0) {
        const resolvedCwd = await resolveCanonicalPath(p.cwd, canonicalWorkspace)
        cwd = resolvedCwd.resolved
        canonicalCwd = resolvedCwd.canonical
      } else {
        cwd = canonicalWorkspace
        canonicalCwd = canonicalWorkspace
      }
    } else if (method === "host.net") {
      const p = params as NetParams | null
      if (typeof p?.url === "string") {
        netUrl = p.url
      }
    }

    const decision = evaluateCapability(
      {
        skill: ctx.skill.name,
        capability: method,
        bundleSha256: ctx.skill.bundleSha256,
        bundleMode: ctx.skill.mode,
        workspaceRoot: canonicalWorkspace,
        declared: ctx.skill.manifest.capabilities,
        ...(targetPath !== undefined ? { targetPath } : {}),
        ...(canonicalTargetPath !== undefined ? { canonicalTargetPath } : {}),
        ...(command !== undefined ? { command } : {}),
        ...(cwd !== undefined ? { cwd } : {}),
        ...(canonicalCwd !== undefined ? { canonicalCwd } : {}),
        ...(netUrl !== undefined ? { netUrl } : {}),
      },
      store,
    )

    if (!decision.allowed) {
      const nowIso = new Date().toISOString()
      await this.audit.append({
        ts: nowIso,
        pageId: ctx.pageId,
        skill: ctx.skill.name,
        actor: "system",
        projectDir: canonicalWorkspace,
        scope: ctx.skill.source === "global" ? "user" : "project",
        kind: "syscall",
        capability: method,
        target,
        decision: "deny",
        reason: decision.reason,
        latencyMs: Math.round(performance.now() - start),
      })

      this.onDenied?.({
        skill: ctx.skill.name,
        pageId: ctx.pageId,
        capability: method,
        target,
        reason: decision.reason,
        at: nowIso,
        projectDir: canonicalWorkspace,
        source: ctx.skill.source,
      })

      throw new CapabilityDeniedError({
        code: decision.code,
        message: decision.reason,
      })
    }

    try {
      let result: unknown

      if (method === "host.fs.read") {
        result = await this.execFsRead(params as FsReadParams, canonicalTargetPath!)
      } else if (method === "host.fs.write") {
        result = await this.execFsWrite(params as FsWriteParams, canonicalTargetPath!)
      } else if (method === "host.fs.watch") {
        result = this.execFsWatch(params as FsWatchParams, canonicalTargetPath!, ctx)
      } else if (method === "host.exec") {
        result = await this.execCommand(params as ExecParams, canonicalCwd ?? canonicalWorkspace)
      } else {
        result = await this.execNet(params as NetParams)
      }

      await this.audit.append({
        ts: new Date().toISOString(),
        pageId: ctx.pageId,
        skill: ctx.skill.name,
        actor: "system",
        projectDir: canonicalWorkspace,
        scope: ctx.skill.source === "global" ? "user" : "project",
        kind: "syscall",
        capability: method,
        target,
        decision: "allow",
        latencyMs: Math.round(performance.now() - start),
      })

      return result
    } catch (err) {
      if (err instanceof CapabilityDeniedError) {
        throw err
      }
      const message = err instanceof Error ? err.message : String(err)

      throw new CapabilityDeniedError({
        code: ERROR_CODES.E_INTERNAL,
        message,
      })
    }
  }

  private async execFsRead(params: FsReadParams, canonicalPath: string): Promise<FsReadResult> {
    if (params.listDir) {
      const entries = await readdir(canonicalPath)

      return { path: params.path, entries: entries.sort() }
    }

    if (params.encoding === "base64") {
      const bytes = await readFile(canonicalPath)

      return { path: params.path, content: Buffer.from(bytes).toString("base64") }
    }

    const content = await readFile(canonicalPath, "utf8")

    return { path: params.path, content }
  }

  private async execFsWrite(params: FsWriteParams, canonicalPath: string): Promise<FsWriteResult> {
    if (params.remove) {
      await unlink(canonicalPath)

      return { path: params.path, removed: true }
    }

    await mkdir(dirname(canonicalPath), { recursive: true })

    if (params.encoding === "base64") {
      const bytes = Buffer.from(params.content ?? "", "base64")
      await writeFileAtomic(canonicalPath, bytes)

      return { path: params.path, bytesWritten: bytes.byteLength }
    }

    const text = params.content ?? ""
    await writeFileAtomic(canonicalPath, text)

    return { path: params.path, bytesWritten: Buffer.byteLength(text, "utf8") }
  }

  private execFsWatch(
    params: FsWatchParams,
    canonicalPath: string,
    ctx: HostSyscallContext,
  ): { readonly watchId: string } {
    this.watchSeq += 1
    const watchId = `w-${this.watchSeq}`
    const watcher = fsWatch(canonicalPath, (eventType, filename) => {
      ctx.emitWatchEvent?.({
        watchId,
        path: filename ? join(params.path, filename.toString()) : params.path,
        eventType: eventType === "rename" ? "rename" : "change",
      })
    })
    const list = this.watches.get(ctx.pageId) ?? []
    list.push({ watchId, close: () => watcher.close() })
    this.watches.set(ctx.pageId, list)

    return { watchId }
  }

  private async execCommand(params: ExecParams, cwd: string): Promise<ExecResult> {
    const argv = [params.command, ...(params.args ?? [])]
    const proc = Bun.spawn(argv, {
      cwd,
      stdout: "pipe",
      stderr: "pipe",
    })

    const timeoutMs = params.timeoutMs ?? 15_000
    let timer: ReturnType<typeof setTimeout> | undefined

    try {
      const exitPromise = proc.exited
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          proc.kill()
          reject(new Error(`command "${params.command}" timed out after ${timeoutMs}ms`))
        }, timeoutMs)
      })
      const exitCode = await Promise.race([exitPromise, timeoutPromise])
      const [stdout, stderr] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
      ])

      return { exitCode, stdout, stderr }
    } finally {
      if (timer) {
        clearTimeout(timer)
      }
    }
  }

  private async execNet(params: NetParams): Promise<NetResult> {
    const response = await fetch(params.url, {
      method: params.method ?? "GET",
      ...(params.headers ? { headers: params.headers } : {}),
      ...(params.body !== undefined ? { body: params.body } : {}),
      redirect: "manual",
    })
    const headers: Record<string, string> = {}

    response.headers.forEach((value, key) => {
      headers[key] = value
    })
    const body = await response.text()

    return {
      status: response.status,
      headers,
      body,
    }
  }
}
