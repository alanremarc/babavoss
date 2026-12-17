// Lightpanda CDP-over-WebSocket HeadlessRuntime adapter and composite runtime selector

import { createServer } from "node:net"
import type { HeadlessInstance, HeadlessLaunchSpec, HeadlessRuntime } from "../contracts/index.ts"

interface CdpMessage {
  readonly id?: number
  readonly method?: string
  readonly result?: Record<string, unknown>
  readonly error?: { readonly message?: string }
}

async function allocateFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address()
      const port = typeof addr === "object" && addr ? addr.port : 0
      srv.close((err) => {
        if (err) {
          reject(err)
        } else {
          resolve(port)
        }
      })
    })
    srv.on("error", reject)
  })
}

async function waitForCdpWebSocketUrl(port: number, timeoutMs = 8_000): Promise<string> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`)

      if (res.ok) {
        const json = (await res.json()) as { webSocketDebuggerUrl?: string }

        if (json.webSocketDebuggerUrl) {
          return json.webSocketDebuggerUrl
        }
      }
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 40))
  }

  throw new Error(`Lightpanda CDP endpoint on 127.0.0.1:${port} did not become ready within ${timeoutMs}ms`)
}

class CdpClient {
  private readonly ws: WebSocket
  private seq = 0
  private readonly pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>()

  private constructor(ws: WebSocket) {
    this.ws = ws
    this.ws.addEventListener("message", (ev) => {
      try {
        const msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data)) as CdpMessage

        if (typeof msg.id === "number") {
          const req = this.pending.get(msg.id)

          if (!req) {
            return
          }
          this.pending.delete(msg.id)
          if (msg.error) {
            req.reject(new Error(msg.error.message ?? "CDP error"))
          } else {
            req.resolve(msg.result ?? {})
          }
        }
      } catch {
        // Ignore malformed CDP frame
      }
    })
  }

  static async connect(wsUrl: string): Promise<CdpClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl)
      ws.addEventListener("open", () => resolve(new CdpClient(ws)), { once: true })
      ws.addEventListener("error", () => reject(new Error(`Failed to connect to Lightpanda CDP at ${wsUrl}`)), { once: true })
    })
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    this.seq += 1
    const id = this.seq

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
  }

  close(): void {
    this.ws.close()
  }
}

export class LightpandaRuntime implements HeadlessRuntime {
  readonly name = "lightpanda"

  resolveBinary(): string | null {
    const fromEnv = process.env.SURFACE_LIGHTPANDA_BIN

    if (fromEnv && fromEnv.trim().length > 0) {
      return fromEnv.trim()
    }

    return Bun.which("lightpanda")
  }

  async isAvailable(): Promise<boolean> {
    return this.resolveBinary() !== null
  }

  async launch(spec: HeadlessLaunchSpec): Promise<HeadlessInstance> {
    const bin = this.resolveBinary()

    if (!bin) {
      throw new Error("lightpanda binary not found (set SURFACE_LIGHTPANDA_BIN or install lightpanda)")
    }

    const cdpPort = await allocateFreePort()
    const proc = Bun.spawn([bin, "serve", "--host", "127.0.0.1", "--port", String(cdpPort)], {
      stdout: "ignore",
      stderr: "ignore",
    })

    let cdp: CdpClient | null = null

    try {
      const wsUrl = await waitForCdpWebSocketUrl(cdpPort)
      cdp = await CdpClient.connect(wsUrl)
      const created = await cdp.send("Target.createTarget", { url: "about:blank" })
      const targetId = String(created.targetId ?? "")
      const attached = await cdp.send("Target.attachToTarget", { targetId, flatten: true })
      const sessionId = typeof attached.sessionId === "string" ? attached.sessionId : undefined

      await cdp.send("Page.enable", {}, sessionId)
      await cdp.send("Runtime.enable", {}, sessionId)
      await cdp.send(
        "Page.addScriptToEvaluateOnNewDocument",
        { source: "window.__SURFACE_HEADLESS = true;" },
        sessionId,
      )
      const headlessUrl = `${spec.pageUrl}${spec.pageUrl.includes("?") ? "&" : "?"}__headless=1&__token=${encodeURIComponent(spec.launchToken)}`
      await cdp.send("Page.navigate", { url: headlessUrl }, sessionId)
    } catch (err) {
      cdp?.close()
      proc.kill()
      throw err
    }

    const id = `lightpanda-${crypto.randomUUID().slice(0, 8)}`

    return {
      id,
      backend: this.name,
      async stop(): Promise<void> {
        cdp?.close()
        proc.kill()
        await proc.exited.catch(() => {})
      },
    }
  }
}

export class CompositeHeadlessRuntime implements HeadlessRuntime {
  private readonly primary: HeadlessRuntime
  private readonly fallback: HeadlessRuntime
  private selected: HeadlessRuntime | null = null

  constructor(primary: HeadlessRuntime, fallback: HeadlessRuntime) {
    this.primary = primary
    this.fallback = fallback
  }

  get name(): string {
    return this.selected?.name ?? `${this.primary.name}|${this.fallback.name}`
  }

  async resolveBackend(): Promise<HeadlessRuntime> {
    if (process.env.SURFACE_HEADLESS === "worker") {
      this.selected = this.fallback

      return this.fallback
    }
    if (await this.primary.isAvailable()) {
      this.selected = this.primary

      return this.primary
    }
    this.selected = this.fallback

    return this.fallback
  }

  async isAvailable(): Promise<boolean> {
    return (await this.primary.isAvailable()) || (await this.fallback.isAvailable())
  }

  async launch(spec: HeadlessLaunchSpec): Promise<HeadlessInstance> {
    const backend = await this.resolveBackend()

    return backend.launch(spec)
  }
}
