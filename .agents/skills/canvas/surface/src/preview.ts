// Render a sandboxed Canvas document in a fresh Chrome profile over private DevTools pipes.
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Readable, Writable } from "node:stream"
import { frameSandbox } from "../document.ts"

export type Shot = { image: string; html: string; width: number; height: number; contentHeight: number; diagnostics: string[] }
type Capture = { width: number; height: number; mode: "light" | "dark"; reduced: boolean }
type Reply = { id?: number; result?: unknown; error?: { message: string }; method?: string; params?: { entry?: { level: string; text: string } } }

export const chromePath = () =>
  process.env.BABAVOSS_CANVAS_CHROME ?? Bun.which("google-chrome") ?? Bun.which("chromium") ?? Bun.which("chromium-browser") ??
  ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].find(existsSync)

export async function screenshot(html: string, name: string, options: Capture, signal: AbortSignal): Promise<Shot> {
  signal.throwIfAborted()

  const chrome = chromePath()

  if (!chrome) throw new Error("Install Chrome or Chromium, or set BABAVOSS_CANVAS_CHROME to its executable in the runtime environment")

  const dir = await mkdtemp(join(tmpdir(), "babavoss-canvas-"))
  const profile = join(dir, "profile")
  const stop = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
  const child = spawn(chrome, [
    "--headless", "--remote-debugging-pipe", "--no-first-run", "--disable-background-networking", "--disable-extensions",
    `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] })
  const input = child.stdio[3] as Writable | null
  const output = child.stdio[4] as Readable | null
  const diagnostics: string[] = []
  const pending = new Map<number, (reply: Reply) => void>()
  let sequence = 0
  let buffer = ""
  let stderr = ""
  let ended: Error | undefined
  let keep = false

  const add = (message: string) => {
    const line = message.slice(0, 400)

    if (diagnostics.length < 20 && !diagnostics.includes(line)) diagnostics.push(line)
  }
  const fail = (error: Error) => {
    ended ??= error
    for (const reply of pending.values()) reply({ error: ended })
    pending.clear()
  }
  const closed = new Promise<void>((done) => {
    child.once("close", (code) => {
      fail(new Error(stderr.trim().split("\n").at(-1) || `Chrome closed (${code})`))
      done()
    })
  })
  const abort = () => fail(new Error(signal.aborted ? "Canvas render was cancelled" : "Chrome did not finish in 15 seconds"))

  child.on("error", fail)
  child.stderr?.setEncoding("utf8").on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-4096) })
  input?.on("error", fail)
  output?.on("error", fail)
  output?.setEncoding("utf8").on("data", (chunk: string) => {
    buffer += chunk
    const frames = buffer.split("\0")

    buffer = frames.pop()!
    for (const frame of frames) {
      if (!frame) continue
      let reply: Reply

      try {
        reply = JSON.parse(frame)
      } catch {
        fail(new Error("Chrome sent an invalid DevTools reply"))
        return
      }

      if (reply.id !== undefined) {
        const receive = pending.get(reply.id)

        pending.delete(reply.id)
        receive?.(reply)
      }
      const entry = reply.params?.entry

      if (reply.method === "Log.entryAdded" && entry && ["error", "warning"].includes(entry.level)) add(entry.text)
    }
  })
  stop.addEventListener("abort", abort, { once: true })
  if (stop.aborted) abort()

  const send = <T>(method: string, params = {}, sessionId?: string) => new Promise<T>((resolve, reject) => {
    if (ended || !input || !output) return reject(ended ?? new Error("Chrome DevTools pipes are unavailable"))
    const id = ++sequence

    pending.set(id, (reply) => reply.error ? reject(new Error(reply.error.message)) : resolve(reply.result as T))
    input.write(JSON.stringify({ id, method, params, sessionId }) + "\0")
  })

  try {
    const { targetId } = await send<{ targetId: string }>("Target.createTarget", { url: "about:blank" })
    const { sessionId } = await send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true })
    const page = <T>(method: string, params = {}) => send<T>(method, params, sessionId)
    const device = (height: number) => page("Emulation.setDeviceMetricsOverride", {
      width: options.width, height, deviceScaleFactor: 1, mobile: false,
    })

    await page("Log.enable")
    await page("Network.enable")
    await page("Network.setBlockedURLs", { urls: ["http://*", "https://*", "file://*", "ftp://*"] })
    await page("Emulation.setEmulatedMedia", { features: [
      { name: "prefers-color-scheme", value: options.mode },
      { name: "prefers-reduced-motion", value: options.reduced ? "reduce" : "no-preference" },
    ] })
    await device(options.height)

    const layout = await page<{ result: { value?: { height: number; width: number } }; exceptionDetails?: unknown }>("Runtime.evaluate", {
      awaitPromise: true,
      returnByValue: true,
      expression: `new Promise(resolve => {
        document.body.style.margin = "0"
        const frame = document.createElement("iframe")
        frame.setAttribute("sandbox", ${JSON.stringify(frameSandbox)})
        frame.style.cssText = "display:block;width:100vw;height:100vh;border:0"
        frame.onload = async () => {
          const doc = frame.contentDocument
          if (!doc?.body) return resolve(null)
          await doc.fonts.ready
          resolve({ height: doc.body.scrollHeight, width: doc.documentElement.scrollWidth })
        }
        frame.srcdoc = ${JSON.stringify(html)}
        document.body.append(frame)
      })`,
    })
    const size = layout.result.value

    if (layout.exceptionDetails || !size) throw new Error("Chrome could not measure the Canvas document")
    if (size.width > options.width) add(`Content is ${size.width}px wide in a ${options.width}px viewport`)

    const height = Math.min(2400, Math.max(1, size.height))
    const image = join(dir, `${name}.png`)
    const source = join(dir, `${name}.html`)

    if (size.height > height) add(`Content is ${size.height}px high. The screenshot shows the first ${height}px`)
    await device(height)
    const { data } = await page<{ data: string }>("Page.captureScreenshot", { format: "png" })

    await Promise.all([writeFile(image, Buffer.from(data, "base64")), writeFile(source, html)])
    keep = true

    return { image, html: source, width: options.width, height, contentHeight: size.height, diagnostics }
  } finally {
    stop.removeEventListener("abort", abort)
    child.kill()
    await closed
    await rm(keep ? profile : dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
