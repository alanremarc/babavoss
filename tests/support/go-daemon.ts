// Black-box test harness spawning the compiled Go `dist/baba` daemon and CLI against isolated throwaway homes

import { existsSync } from "node:fs"
import { mkdir, readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import type { DaemonInfo } from "../../sdk/contracts/index.ts"

export const REPO_ROOT = resolve(new URL("../..", import.meta.url).pathname)
export const BABA_BIN = join(REPO_ROOT, "dist", "baba")

export interface GoDaemonHandle {
  readonly info: DaemonInfo
  readonly api: <T>(path: string, init?: RequestInit) => Promise<{ status: number; data: T }>
  readonly stop: () => Promise<void>
}

export async function runGoBaba(
  args: readonly string[],
  env: {
    readonly dataDir: string
    readonly cwd: string
    readonly extraEnv?: Readonly<Record<string, string>>
  },
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  if (!existsSync(BABA_BIN)) {
    throw new Error(`Missing Go binary at ${BABA_BIN}; run "bun run build:go" first`)
  }

  const proc = Bun.spawn([BABA_BIN, ...args], {
    cwd: env.cwd,
    env: {
      ...process.env,
      HOME: env.dataDir,
      XDG_CONFIG_HOME: join(env.dataDir, ".config"),
      BABAVOSS_DATA: env.dataDir,
      BABAVOSS_PORT: "0",
      BABAVOSS_HEADLESS: "qjs",
      ...(env.extraEnv ?? {}),
    },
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

export async function startGoDaemon(opts: {
  readonly dataDir: string
  readonly home: string
  readonly extraEnv?: Readonly<Record<string, string>>
}): Promise<GoDaemonHandle> {
  if (!existsSync(BABA_BIN)) {
    throw new Error(`Missing Go binary at ${BABA_BIN}; run "bun run build:go" first`)
  }

  await mkdir(opts.dataDir, { recursive: true })

  const proc = Bun.spawn(
    [
      BABA_BIN,
      "daemon",
      "start",
      "--foreground",
      "--data",
      opts.dataDir,
      "--port",
      "0",
      "--home",
      opts.home,
    ],
    {
      cwd: opts.home,
      env: {
        ...process.env,
        HOME: opts.dataDir,
        XDG_CONFIG_HOME: join(opts.dataDir, ".config"),
        BABAVOSS_DATA: opts.dataDir,
        BABAVOSS_PORT: "0",
        BABAVOSS_HEADLESS: "qjs",
        BABAVOSS_HOST_MODE: "ephemeral",
        ...(opts.extraEnv ?? {}),
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  )

  const daemonFile = join(opts.dataDir, "runtime", "daemon.json")
  const deadline = Date.now() + 10_000
  let info: DaemonInfo | null = null

  while (Date.now() < deadline) {
    try {
      const raw = await readFile(daemonFile, "utf8")
      const parsed = JSON.parse(raw) as DaemonInfo
      const res = await fetch(`http://127.0.0.1:${parsed.port}/__api/status`, {
        headers: { authorization: `Bearer ${parsed.token}` },
      })

      if (res.ok) {
        info = parsed
        break
      }
    } catch {
      // Poll until daemon writes daemon.json and responds on loopback
    }
    await new Promise((r) => setTimeout(r, 25))
  }

  if (!info) {
    proc.kill()
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text().catch(() => ""),
      new Response(proc.stderr).text().catch(() => ""),
    ])
    throw new Error(`Timed out waiting for Go daemon to start\nstdout: ${stdout}\nstderr: ${stderr}`)
  }

  const daemonInfo = info

  const api = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; data: T }> => {
    const headers = new Headers(init.headers)
    headers.set("authorization", `Bearer ${daemonInfo.token}`)
    if (init.body && !headers.has("content-type")) {
      headers.set("content-type", "application/json")
    }
    const res = await fetch(`http://127.0.0.1:${daemonInfo.port}${path}`, {
      ...init,
      headers,
    })
    const data = (await res.json()) as T

    return { status: res.status, data }
  }

  const stop = async (): Promise<void> => {
    try {
      await fetch(`http://127.0.0.1:${daemonInfo.port}/__api/shutdown`, {
        method: "POST",
        headers: { authorization: `Bearer ${daemonInfo.token}` },
      })
    } catch {
      // Fallback to signal below if HTTP server is already closing
    }

    const waitExit = Promise.race([
      proc.exited,
      new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), 2_000)),
    ])
    const outcome = await waitExit

    if (outcome === "timeout") {
      proc.kill()
      await proc.exited.catch(() => {})
    }
  }

  return { info: daemonInfo, api, stop }
}
