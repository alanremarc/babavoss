#!/usr/bin/env bun
// Thin Surface OS CLI (`surf`): daemon lifecycle, skill view/act/--gen/-e batching, pack, permit, and diagnose

import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import type {
  ApiActResponse,
  ApiBatchResponse,
  ApiDiagnoseResponse,
  ApiListResponse,
  ApiPermitResponse,
  ApiStatusResponse,
  ApiViewResponse,
  DaemonInfo,
} from "../contracts/index.ts"
import {
  formatDiagnosticReport,
  formatNotices,
  formatViewDiff,
  formatViewRead,
  formatViewSnapshot,
} from "../core/index.ts"
import { packSkillDir, resolveSkillDir } from "./pack.ts"
import { parseCliArgs } from "./parse.ts"
import type { CommonCliFlags } from "./parse.ts"

const DAEMON_ENTRY = resolve(new URL("../daemon/run.ts", import.meta.url).pathname)

function resolveHomeDir(override?: string): string {
  return resolve(override ?? process.env.SURFACE_HOME ?? join(homedir(), ".surface"))
}

async function readRunningDaemon(homeDir: string): Promise<DaemonInfo | null> {
  try {
    const raw = await readFile(join(homeDir, "daemon.json"), "utf8")
    const info = JSON.parse(raw) as DaemonInfo
    const res = await fetch(`http://127.0.0.1:${info.port}/__api/status`, {
      headers: { authorization: `Bearer ${info.token}` },
    })

    if (res.ok) {
      return info
    }

    return null
  } catch {
    return null
  }
}

async function waitForDaemon(homeDir: string, timeoutMs = 8_000): Promise<DaemonInfo> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    const running = await readRunningDaemon(homeDir)

    if (running) {
      return running
    }
    await new Promise((r) => setTimeout(r, 40))
  }

  throw new Error(`Timed out waiting for surface-daemon in ${homeDir} to start`)
}

async function startDaemonBackground(flags: CommonCliFlags): Promise<DaemonInfo> {
  const homeDir = resolveHomeDir(flags.home)
  const existing = await readRunningDaemon(homeDir)

  if (existing) {
    return existing
  }

  const projectDir = resolve(flags.projectDir ?? process.cwd())
  const spawnArgs = [process.execPath, DAEMON_ENTRY, "--home", homeDir, "--project", projectDir]

  if (flags.port !== undefined) {
    spawnArgs.push("--port", String(flags.port))
  }

  const child = Bun.spawn(spawnArgs, {
    env: {
      ...process.env,
      SURFACE_HOME: homeDir,
      ...(flags.port !== undefined ? { SURFACE_PORT: String(flags.port) } : {}),
    },
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  })
  child.unref()

  return waitForDaemon(homeDir)
}

async function apiFetch<T>(
  info: DaemonInfo,
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; data: T }> {
  const headers = new Headers(init.headers)
  headers.set("authorization", `Bearer ${info.token}`)

  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json")
  }

  const res = await fetch(`http://127.0.0.1:${info.port}${path}`, {
    ...init,
    headers,
  })
  const data = (await res.json()) as T

  return { status: res.status, data }
}

function printHelp(): void {
  console.log(`surf — Surface OS CLI

Usage:
  surf daemon start|stop|status [--port N] [--home DIR] [--foreground]
  surf ls | surf / [--session S]
  surf open <skill> [--session S]
  surf <skill> [route] [--full] [--session S]
  surf <skill> [route] <handle> [k=v ... | '<json>'] --gen <N> [--session S]
  surf <skill> act <handle> [k=v ... | '<json>'] --gen <N> [--session S]
  surf -e "<expr>" -e "<expr>" [--gen <N>] [--session S]
  surf pack <skill>
  surf permit <skill>
  surf diagnose [session]

Flags:
  --session <name>   Session slug (default: $SURFACE_SESSION or "main")
  --gen <N>          Optimistic concurrency generation for mutations
  --full             Force full ViewSnapshot instead of net diff
  --json             Emit raw JSON response
  --home <dir>       Override SURFACE_HOME
  --port <N>         Override SURFACE_PORT (0 for ephemeral)`)
}

function formatActOutcome(res: ApiActResponse): { exitCode: number; text: string } {
  const noticeLine = formatNotices(res.notices)
  const prefix = noticeLine ? `${noticeLine}\n` : ""

  if (res.ok) {
    const header = `200 OK ${res.skill} (gen ${res.gen}${res.quiet ? ", quiet" : ""})${res.summary ? ` — ${res.summary}` : ""}`
    const viewText = res.view ? `\n${formatViewRead(res.skill, res.view)}` : ""

    return { exitCode: 0, text: `${prefix}${header}${viewText}` }
  }

  if (res.status === 422) {
    return {
      exitCode: 2,
      text: `${prefix}422 Refused ${res.skill} (gen ${res.gen}): ${res.reason}`,
    }
  }

  const lines = [
    `${prefix}409 Conflict ${res.skill}: expected gen ${res.expectedGen}, current gen ${res.currentGen}`,
  ]

  if (res.diff && !res.diff.empty) {
    lines.push(formatViewDiff(res.skill, res.expectedGen, res.currentGen, res.diff))
  } else if (res.view) {
    lines.push(formatViewSnapshot(res.skill, res.currentGen, res.view))
  }

  return { exitCode: 3, text: lines.join("\n") }
}

export async function runCli(argv: readonly string[]): Promise<number> {
  const cmd = parseCliArgs(argv)
  const homeDir = resolveHomeDir(cmd.flags.home)
  const projectDir = resolve(cmd.flags.projectDir ?? process.cwd())

  if (cmd.kind === "help") {
    printHelp()

    return 0
  }

  if (cmd.kind === "pack") {
    const skillDir = await resolveSkillDir(cmd.skill, projectDir)
    const packed = await packSkillDir(skillDir)

    if (cmd.flags.json) {
      console.log(JSON.stringify(packed, null, 2))
    } else {
      console.log(`packed ${packed.skill} -> ${packed.distDir}`)
      console.log(`bundleSha256: ${packed.bundleSha256}`)
      console.log(`files: ${packed.files.join(", ")}`)
    }

    return 0
  }

  if (cmd.kind === "daemon") {
    if (cmd.subcommand === "status") {
      const running = await readRunningDaemon(homeDir)

      if (!running) {
        if (cmd.flags.json) {
          console.log(JSON.stringify({ running: false, home: homeDir }))
        } else {
          console.log(`surface-daemon: stopped (home=${homeDir})`)
        }

        return 1
      }

      const { data } = await apiFetch<ApiStatusResponse>(running, "/__api/status")

      if (cmd.flags.json) {
        console.log(JSON.stringify({ running: true, ...data }, null, 2))
      } else {
        console.log(`surface-daemon: running pid=${data.pid} port=${data.port} backend=${data.headlessBackend} home=${data.home}`)
      }

      return 0
    }

    if (cmd.subcommand === "stop") {
      const running = await readRunningDaemon(homeDir)

      if (!running) {
        console.log("surface-daemon: already stopped")

        return 0
      }

      await apiFetch(running, "/__api/shutdown", { method: "POST" }).catch(() => {})
      console.log(`surface-daemon: stopped (pid=${running.pid})`)

      return 0
    }

    if (cmd.foreground) {
      const proc = Bun.spawn(
        [
          process.execPath,
          DAEMON_ENTRY,
          "--home",
          homeDir,
          "--project",
          projectDir,
          ...(cmd.flags.port !== undefined ? ["--port", String(cmd.flags.port)] : []),
        ],
        {
          stdio: ["inherit", "inherit", "inherit"],
          env: {
            ...process.env,
            SURFACE_HOME: homeDir,
            ...(cmd.flags.port !== undefined ? { SURFACE_PORT: String(cmd.flags.port) } : {}),
          },
        },
      )

      return proc.exited
    }

    const info = await startDaemonBackground(cmd.flags)

    if (cmd.flags.json) {
      console.log(JSON.stringify(info, null, 2))
    } else {
      console.log(`surface-daemon: started http://127.0.0.1:${info.port} (pid=${info.pid})`)
    }

    return 0
  }

  const info = await startDaemonBackground(cmd.flags)

  if (cmd.kind === "ls") {
    const query = new URLSearchParams({ session: cmd.flags.session, projectDir })
    const { data } = await apiFetch<ApiListResponse>(info, `/__api/ls?${query.toString()}`)

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))

      return 0
    }

    const notices = formatNotices(data.notices)
    if (notices) {
      console.log(notices)
    }
    console.log(`session: ${data.session} (launcher: http://localhost:${info.port}/)`)
    if (data.skills.length === 0) {
      console.log("  (no skills discovered)")

      return 0
    }
    for (const s of data.skills) {
      console.log(`  ${s.name}  [${s.owner}]  gen=${s.gen}  ${s.mode}  ${s.hasUi ? "visual" : "script"}  ${s.url}`)
    }

    return 0
  }

  if (cmd.kind === "open") {
    const { status, data } = await apiFetch<{ url?: string; fallbackUrl?: string; error?: { message: string } }>(
      info,
      "/__api/open",
      {
        method: "POST",
        body: JSON.stringify({ session: cmd.flags.session, skill: cmd.skill, projectDir }),
      },
    )

    if (status !== 200) {
      console.error(data.error?.message ?? `Failed to open ${cmd.skill}`)

      return 1
    }

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))
    } else {
      console.log(data.url)
    }

    return 0
  }

  if (cmd.kind === "permit") {
    const { status, data } = await apiFetch<ApiPermitResponse & { error?: { message: string } }>(
      info,
      "/__api/permit",
      {
        method: "POST",
        body: JSON.stringify({ skill: cmd.skill, projectDir }),
      },
    )

    if (status !== 200) {
      console.error(data.error?.message ?? `Failed to permit ${cmd.skill}`)

      return 1
    }

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))
    } else {
      const caps = Object.keys(data.capabilities)
      console.log(`permitted ${data.skill} (${data.mode}, bundleSha256=${data.bundleSha256})`)
      console.log(`capabilities: ${caps.length > 0 ? caps.join(", ") : "(none)"}`)
    }

    return 0
  }

  if (cmd.kind === "diagnose") {
    const query = new URLSearchParams({ session: cmd.targetSession })
    const { data } = await apiFetch<ApiDiagnoseResponse>(info, `/__api/diagnose?${query.toString()}`)

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))
    } else {
      console.log(`session: ${data.session}`)
      console.log(formatDiagnosticReport(data.report))
    }

    return 0
  }

  if (cmd.kind === "view") {
    const { status, data } = await apiFetch<ApiViewResponse & { error?: { message: string } }>(
      info,
      "/__api/view",
      {
        method: "POST",
        body: JSON.stringify({
          session: cmd.flags.session,
          skill: cmd.skill,
          route: cmd.route,
          full: cmd.flags.full,
          projectDir,
        }),
      },
    )

    if (status !== 200) {
      console.error(data.error?.message ?? `Failed to read ${cmd.skill}`)

      return 1
    }

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))
    } else {
      console.log(formatViewRead(data.skill, data.result, data.notices))
    }

    return 0
  }

  if (cmd.kind === "act") {
    if (cmd.flags.gen === undefined) {
      console.error(`Missing --gen <N> for mutating action "${cmd.skill} ${cmd.handle}"`)

      return 1
    }

    const { data } = await apiFetch<ApiActResponse>(info, "/__api/act", {
      method: "POST",
      body: JSON.stringify({
        session: cmd.flags.session,
        skill: cmd.skill,
        handle: cmd.handle,
        payload: cmd.payload,
        gen: cmd.flags.gen,
        ...(cmd.route ? { route: cmd.route } : {}),
        projectDir,
      }),
    })

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))

      return data.ok ? 0 : data.status === 409 ? 3 : 2
    }

    const formatted = formatActOutcome(data)
    console.log(formatted.text)

    return formatted.exitCode
  }

  // Batch (-e)
  const { data } = await apiFetch<ApiBatchResponse>(info, "/__api/batch", {
    method: "POST",
    body: JSON.stringify({
      session: cmd.flags.session,
      ...(cmd.flags.gen !== undefined ? { startGen: cmd.flags.gen } : {}),
      steps: cmd.steps,
      projectDir,
    }),
  })

  if (cmd.flags.json) {
    console.log(JSON.stringify(data, null, 2))

    return data.ok ? 0 : 2
  }

  const noticeText = formatNotices(data.notices)
  if (noticeText) {
    console.log(noticeText)
  }

  for (const r of data.results) {
    if (r.step.kind === "view" && r.view) {
      console.log(`[step ${r.index + 1}] ${formatViewRead(r.step.skill, r.view)}`)
    } else if (r.act) {
      const formatted = formatActOutcome(r.act)
      console.log(`[step ${r.index + 1}] ${formatted.text}`)
    } else if (r.error) {
      console.log(`[step ${r.index + 1}] error (${r.error.code}): ${r.error.message}`)
    }
  }

  return data.ok ? 0 : 2
}

if (import.meta.main) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exit(code)
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err))
      process.exit(1)
    })
}
