// Black-box harness for the built `dist/baba`: a voss on throwaway folders, its CLI, and a screen of one of its babas

import { existsSync } from "node:fs"
import { mkdir, readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import type { ActResult, BabaView, ScreenToVoss, VossInfo, VossToScreen } from "../../sdk/contracts/index.ts"

export const REPO_ROOT = resolve(new URL("../..", import.meta.url).pathname)
export const BABA_BIN = join(REPO_ROOT, "dist", "baba")

export interface RunningVoss {
  readonly info: VossInfo
  readonly api: <T>(path: string, init?: RequestInit) => Promise<{ status: number; data: T }>
  readonly stop: () => Promise<void>
}

/** Polls until the predicate holds. It throws when that takes longer than `timeoutMs`. */
export async function pollUntil(predicate: () => boolean | Promise<boolean>, timeoutMs = 6_000): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (!(await predicate())) {
    if (Date.now() > deadline) {
      throw new Error(`pollUntil timed out after ${timeoutMs}ms`)
    }
    await new Promise((r) => setTimeout(r, 20))
  }
}

/** An environment in which nothing reaches the person's own voss, its data folder, or their browser. */
function isolatedEnv(dataDir: string, extraEnv: Readonly<Record<string, string>> = {}): Record<string, string | undefined> {
  return {
    ...process.env,
    HOME: dataDir,
    XDG_CONFIG_HOME: join(dataDir, ".config"),
    BABAVOSS_DATA: dataDir,
    BABAVOSS_PORT: "0",
    BABAVOSS_MODE: "temporary",
    DISPLAY: "",
    WAYLAND_DISPLAY: "",
    ...extraEnv,
  }
}

function requireBinary(): void {
  if (!existsSync(BABA_BIN)) {
    throw new Error(`Missing Go binary at ${BABA_BIN}; run "bun run build:go" first`)
  }
}

export async function runBaba(
  args: readonly string[],
  env: { readonly dataDir: string; readonly cwd: string },
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  requireBinary()
  const proc = Bun.spawn([BABA_BIN, ...args], {
    cwd: env.cwd,
    env: isolatedEnv(env.dataDir),
    stdout: "pipe",
    stderr: "pipe",
  })

  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])

  return { exitCode, stdout, stderr }
}

export async function startVoss(opts: {
  readonly dataDir: string
  readonly folder: string
  readonly extraEnv?: Readonly<Record<string, string>>
}): Promise<RunningVoss> {
  requireBinary()
  await mkdir(opts.dataDir, { recursive: true })

  const proc = Bun.spawn(
    [BABA_BIN, "voss", "start", "--foreground", "--data", opts.dataDir, "--port", "0", "--folder", opts.folder],
    { cwd: opts.folder, env: isolatedEnv(opts.dataDir, opts.extraEnv), stdout: "pipe", stderr: "pipe" },
  )

  const infoFile = join(opts.dataDir, "runtime", "voss.json")
  let started: VossInfo | undefined

  try {
    await pollUntil(async () => {
      try {
        const parsed = JSON.parse(await readFile(infoFile, "utf8")) as VossInfo
        const res = await fetch(`http://127.0.0.1:${parsed.port}/__api/status`, {
          headers: { authorization: `Bearer ${parsed.token}` },
        })
        started = res.ok ? parsed : undefined
      } catch {
        // The voss has not written its file yet, or does not answer yet.
      }

      return started !== undefined
    }, 10_000)
  } catch {
    proc.kill()
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text().catch(() => ""),
      new Response(proc.stderr).text().catch(() => ""),
    ])
    throw new Error(`Timed out waiting for the voss to start\nstdout: ${stdout}\nstderr: ${stderr}`)
  }

  const info = started!

  const api = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; data: T }> => {
    const headers = new Headers(init.headers)
    headers.set("authorization", `Bearer ${info.token}`)
    if (init.body && !headers.has("content-type")) {
      headers.set("content-type", "application/json")
    }
    const res = await fetch(`http://127.0.0.1:${info.port}${path}`, { ...init, headers })

    return { status: res.status, data: (await res.json()) as T }
  }

  const stop = async (): Promise<void> => {
    try {
      await fetch(`http://127.0.0.1:${info.port}/__api/shutdown`, {
        method: "POST",
        headers: { authorization: `Bearer ${info.token}` },
      })
    } catch {
      // It already stops, or the signal below ends it.
    }

    const outcome = await Promise.race([
      proc.exited,
      new Promise<"timeout">((done) => setTimeout(() => done("timeout"), 2_000)),
    ])

    if (outcome === "timeout") {
      proc.kill()
      await proc.exited.catch(() => {})
    }
  }

  return { info, api, stop }
}

/** Asks a baba's own origin for a file, as a browser does: the `Host` header names the baba. */
export function fetchFromBaba(info: VossInfo, tool: string, babaId: string, path = "/"): Promise<Response> {
  return fetch(`http://127.0.0.1:${info.port}${path}`, {
    headers: { host: `${tool}.${babaId}.localhost:${info.port}` },
  })
}

type ScreenRequest = Extract<ScreenToVoss, { readonly type: "act" | "view" }>
type ScreenAnswer = Extract<VossToScreen, { readonly type: "act_result" | "view_result" }>

export interface TestScreen {
  /** The newest gen this screen heard of. */
  readonly gen: number
  view(route?: string): Promise<{ readonly gen: number; readonly view: BabaView }>
  act(action: string, payload?: unknown): Promise<{ readonly gen: number; readonly result: ActResult; readonly view?: BabaView }>
  subscribe(listener: (change: { readonly gen: number; readonly view: BabaView }) => void): void
  close(): void
}

/** Shows a baba the way a browser tab does: it loads the page, then speaks over the page's WebSocket. */
export async function openScreen(info: VossInfo, tool: string, babaId: string): Promise<TestScreen> {
  const page = await fetchFromBaba(info, tool, babaId)
  const token = page.headers.get("x-baba-token")

  if (!page.ok || !token) {
    throw new Error(`The page of ${babaId} answered ${page.status}, ${token ? "with" : "without"} a token`)
  }

  const query = new URLSearchParams({ token, tool, babaId })
  const socket = new WebSocket(`ws://127.0.0.1:${info.port}/__baba/rpc?${query}`)
  const waiting = new Map<string, { resolve: (answer: ScreenAnswer) => void; reject: (reason: Error) => void }>()
  const listeners: ((change: { readonly gen: number; readonly view: BabaView }) => void)[] = []
  let gen = 0
  let asked = 0

  await new Promise<void>((resolve, reject) => {
    const fail = (message: string): void => {
      const reason = new Error(message)
      reject(reason)
      waiting.forEach((request) => request.reject(reason))
      waiting.clear()
    }

    socket.onclose = (ev) => fail(`The screen of ${babaId} lost its connection: ${ev.reason || ev.code}`)
    socket.onmessage = (ev) => {
      const frame = JSON.parse(String(ev.data)) as VossToScreen

      switch (frame.type) {
        case "screen":
          gen = frame.gen
          resolve()
          break
        case "view_push":
          gen = Math.max(gen, frame.gen)
          listeners.forEach((listener) => listener({ gen: frame.gen, view: frame.view }))
          break
        case "act_result":
        case "view_result":
          gen = Math.max(gen, frame.gen)
          waiting.get(frame.id)?.resolve(frame)
          waiting.delete(frame.id)
          break
        case "error":
          if (frame.id === undefined) {
            fail(frame.error.message)
          } else {
            waiting.get(frame.id)?.reject(new Error(frame.error.message))
            waiting.delete(frame.id)
          }
          break
      }
    }
  })

  const ask = <T extends ScreenAnswer["type"]>(expected: T, request: ScreenRequest): Promise<Extract<ScreenAnswer, { readonly type: T }>> =>
    new Promise((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN) {
        reject(new Error(`The screen of ${babaId} is closed`))

        return
      }
      waiting.set(request.id, {
        resolve: (answer) =>
          answer.type === expected
            ? resolve(answer as Extract<ScreenAnswer, { readonly type: T }>)
            : reject(new Error(`Asked for ${expected}, got ${answer.type}`)),
        reject,
      })
      socket.send(JSON.stringify(request))
    })
  const nextId = (): string => `r${(asked += 1)}`

  return {
    get gen(): number {
      return gen
    },
    view: (route = "/") => ask("view_result", { type: "view", id: nextId(), route }),
    act: (action, payload) =>
      ask("act_result", { type: "act", id: nextId(), action, route: "/", ...(payload === undefined ? {} : { payload }) }),
    subscribe: (listener) => void listeners.push(listener),
    close: () => socket.close(),
  }
}
