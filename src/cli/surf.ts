#!/usr/bin/env bun
// Thin Baba Studio CLI (`baba`): daemon lifecycle, pageId sessions, view/act/--gen/-e batch, reload, pack, permit, and diagnose

import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import type {
  ApiActResponse,
  ApiBatchResponse,
  ApiClosePageResponse,
  ApiDiagnoseResponse,
  ApiOpenPageResponse,
  ApiPagesResponse,
  ApiPermitResponse,
  ApiProjectSummary,
  ApiReloadPageResponse,
  ApiRevokeResponse,
  ApiSkillsResponse,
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
import { OsHostServiceManager, resolveDaemonPort } from "../daemon/index.ts"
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

  throw new Error(`Timed out waiting for babastudio daemon in ${homeDir} to start`)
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
  console.log(`baba — Baba Studio Page-First Skill Runtime CLI

Usage:
  baba open [skill] [--headless] [--id <pageId>]     Open Baba Studio on this project, or open/resume a skill page
  baba service [status|install|remove]               Inspect, install, or remove the OS auto-boot host daemon
  baba daemon start|stop|status|restart [--port N]   Manage the running host server/daemon (add --foreground)
  baba skills                                        List discovered skills
  baba pages [--all]                                 List live pages (add --all for saved closed pages)
  baba close <pageId>                                Checkpoint and close a page
  baba reload <pageId>                               Checkpoint, rebuild, and live-reload a page
  baba <pageId> [route] [--full]                     Read page view (net diff by default)
  baba <pageId> [route] <handle> [k=v|json] --gen N  Execute a mutating action with CAS
  baba <pageId> act <handle> [k=v|json] --gen N      Explicit action form
  baba -e "<expr>" -e "<expr>" [--gen N]             Atomic multi-step batch
  baba pack <skill>                                  Build and hash skill dist/ bundle
  baba permit <skill> | revoke <skill>               Approve or revoke hash-pinned capabilities
  baba diagnose [pageId]                             Run audit self-diagnostics

Flags:
  --headless         Boot page in headless VM (Lightpanda / Worker)
  --id <pageId>      Explicit pageId when opening or resuming a saved checkpoint
  --all              Include closed auto-checkpointed pages in \`baba pages\`
  --gen <N>          Optimistic concurrency generation for mutations
  --full             Force full ViewSnapshot instead of net diff
  --json             Emit raw JSON response
  --home <dir>       Override SURFACE_HOME
  --port <N>         Override SURFACE_PORT (0 for ephemeral)`)
}

function formatActOutcome(res: ApiActResponse): { exitCode: number; text: string } {
  const noticeLine = formatNotices(res.notices)
  const prefix = noticeLine ? `${noticeLine}\n` : ""
  const label = `${res.skill} (${res.pageId})`

  if (res.ok) {
    const header = `200 OK ${label} (gen ${res.gen}${res.quiet ? ", quiet" : ""})${res.summary ? ` — ${res.summary}` : ""}`
    const viewText = res.view ? `\n${formatViewRead(label, res.view)}` : ""

    return { exitCode: 0, text: `${prefix}${header}${viewText}` }
  }

  if (res.status === 422) {
    return {
      exitCode: 2,
      text: `${prefix}422 Refused ${label} (gen ${res.gen}): ${res.reason}`,
    }
  }

  const lines = [
    `${prefix}409 Conflict ${label}: expected gen ${res.expectedGen}, current gen ${res.currentGen}`,
  ]

  if (res.diff && !res.diff.empty) {
    lines.push(formatViewDiff(label, res.expectedGen, res.currentGen, res.diff))
  } else if (res.view) {
    lines.push(formatViewSnapshot(label, res.currentGen, res.view))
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

  if (cmd.kind === "service") {
    const port = resolveDaemonPort(cmd.flags.port)
    const running = await readRunningDaemon(homeDir)
    const manager = new OsHostServiceManager({
      bun: process.execPath,
      entry: DAEMON_ENTRY,
      surfaceHome: homeDir,
      port: running?.port ?? port,
      projectDir,
      beforeStart: async () => {
        if (running) {
          await apiFetch(running, "/__api/shutdown", { method: "POST" }).catch(() => {})
          for (let i = 0; i < 40; i += 1) {
            if (!(await readRunningDaemon(homeDir))) {
              break
            }
            await new Promise((r) => setTimeout(r, 50))
          }
        }
      },
    })

    if (cmd.subcommand === "status") {
      const status = await manager.inspect()

      if (cmd.flags.json) {
        console.log(JSON.stringify(status, null, 2))
      } else if (!status.supported) {
        console.log("service: unsupported on this platform (use `baba daemon start`)")
      } else {
        console.log(`service: ${status.installed ? (status.active ? "installed (active)" : "installed (inactive)") : "not installed"}`)
        console.log(`manager: ${status.manager}`)
        if (status.unitFile) {
          console.log(`unit:    ${status.unitFile}`)
        }
      }

      return 0
    }

    if (cmd.subcommand === "install") {
      const installed = await manager.install()

      if (cmd.flags.json) {
        console.log(JSON.stringify(installed, null, 2))
      } else {
        console.log(`service installed: ${installed.unitFile}`)
        console.log(`babastudio auto-starts at login via ${installed.service.manager}`)
      }

      return 0
    }

    const removed = await manager.remove()

    if (cmd.flags.json) {
      console.log(JSON.stringify(removed, null, 2))
    } else {
      console.log(`service removed${removed.unitFile ? `: ${removed.unitFile}` : ""}`)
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
          console.log(`babastudio: stopped (home=${homeDir})`)
        }

        return 1
      }

      const { data } = await apiFetch<ApiStatusResponse>(running, "/__api/status")

      if (cmd.flags.json) {
        console.log(JSON.stringify({ running: true, ...data }, null, 2))
      } else {
        const rssMb = (data.health.rssBytes / (1024 * 1024)).toFixed(1)
        console.log(
          `babastudio: running http://localhost:${data.port}/ mode=${data.mode} pid=${data.pid} rss=${rssMb}MB cpu=${data.health.cpuPercent}% backend=${data.headlessBackend}`,
        )
      }

      return 0
    }

    if (cmd.subcommand === "restart") {
      const running = await readRunningDaemon(homeDir)

      if (!running) {
        const info = await startDaemonBackground(cmd.flags)
        console.log(`babastudio: started http://localhost:${info.port}/ (pid=${info.pid})`)

        return 0
      }

      await apiFetch(running, "/__api/restart", { method: "POST" })
      const deadline = Date.now() + 8_000

      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 120))
        const fresh = await readRunningDaemon(homeDir)

        if (fresh && fresh.pid !== running.pid) {
          if (cmd.flags.json) {
            console.log(JSON.stringify(fresh, null, 2))
          } else {
            console.log(`babastudio: restarted http://localhost:${fresh.port}/ (pid=${fresh.pid})`)
          }

          return 0
        }
      }

      console.log("babastudio: restart triggered")

      return 0
    }

    if (cmd.subcommand === "stop") {
      const running = await readRunningDaemon(homeDir)

      if (!running) {
        console.log("babastudio: already stopped")

        return 0
      }

      await apiFetch(running, "/__api/shutdown", { method: "POST" }).catch(() => {})
      console.log(`babastudio: stopped (pid=${running.pid})`)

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
      console.log(`babastudio: started http://localhost:${info.port}/ (pid=${info.pid})`)
    }

    return 0
  }

  const info = await startDaemonBackground(cmd.flags)

  if (cmd.kind === "skills") {
    const query = new URLSearchParams({ projectDir })
    const { data } = await apiFetch<ApiSkillsResponse>(info, `/__api/skills?${query.toString()}`)

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))

      return 0
    }

    console.log(`studio: http://localhost:${info.port}/`)
    if (data.skills.length === 0) {
      console.log("  (no skills discovered)")

      return 0
    }
    for (const s of data.skills) {
      const caps = Object.keys(s.capabilities)
      console.log(`  ${s.name}  ${s.hasUi ? "visual" : "script"}  ${s.mode}  grant=${s.grantStatus}  caps=[${caps.join(",")}]`)
    }

    return 0
  }

  if (cmd.kind === "pages") {
    const query = new URLSearchParams(cmd.flags.all ? { all: "1" } : {})
    const qs = query.toString()
    const { data } = await apiFetch<ApiPagesResponse>(info, `/__api/pages${qs ? `?${qs}` : ""}`)

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))

      return 0
    }

    const notices = formatNotices(data.notices)
    if (notices) {
      console.log(notices)
    }
    console.log(`studio: http://localhost:${info.port}/`)
    if (data.pages.length === 0) {
      console.log("  (no open pages — open one in Baba Studio or run `baba open <skill>`)")

      return 0
    }
    for (const p of data.pages) {
      console.log(`  ${p.pageId}  ${p.skill}  [${p.runtime}]  gen=${p.gen}  ${p.route}  ${p.studioUrl}`)
    }

    return 0
  }

  if (cmd.kind === "open" && !cmd.skill) {
    const [projRes, statusRes] = await Promise.all([
      apiFetch<ApiProjectSummary & { error?: { message: string } }>(info, "/__api/projects", {
        method: "POST",
        body: JSON.stringify({ path: projectDir }),
      }),
      apiFetch<ApiStatusResponse>(info, "/__api/status"),
    ])

    if (projRes.status !== 200) {
      console.error(projRes.data.error?.message ?? `Failed to register project ${projectDir}`)

      return 1
    }

    const project = projRes.data
    const statusData = statusRes.data
    const studioUrl = `http://localhost:${info.port}/w/${encodeURIComponent(project.slug)}/`
    const homeUrl = `http://localhost:${info.port}/`
    const daemonInstalled = statusData.mode === "service" || statusData.service.installed

    if (cmd.flags.json) {
      console.log(
        JSON.stringify(
          {
            project: {
              slug: project.slug,
              name: project.name,
              path: project.path,
            },
            studioUrl,
            homeUrl,
            mode: statusData.mode,
            daemonInstalled,
            serviceSupported: statusData.service.supported,
          },
          null,
          2,
        ),
      )
    } else {
      console.log(`studio:  ${studioUrl}`)
      console.log(`project: ${project.name} (${project.path})`)

      if (daemonInstalled) {
        console.log(`daemon:  installed (${statusData.service.manager})`)
      } else {
        console.log("daemon:  temporary (auto-start service not installed)")
        console.log(`home:    ${homeUrl}`)
        console.log(
          `tip:     install the auto-start daemon from Home so the next run is faster and babavoss stays on port ${info.port}`,
        )
      }
    }

    return 0
  }

  if (cmd.kind === "open") {
    const { status, data } = await apiFetch<ApiOpenPageResponse & { error?: { message: string } }>(
      info,
      "/__api/open",
      {
        method: "POST",
        body: JSON.stringify({
          skill: cmd.skill,
          ...(cmd.flags.id ? { pageId: cmd.flags.id } : {}),
          ...(cmd.flags.headless ? { headless: true } : {}),
          projectDir,
        }),
      },
    )

    if (status !== 200) {
      console.error(data.error?.message ?? `Failed to open ${cmd.skill}`)

      return 1
    }

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))
    } else {
      console.log(`${data.pageId}  ${data.skill}  [${data.runtime}]  gen=${data.gen}  ${data.studioUrl}`)
    }

    return 0
  }

  if (cmd.kind === "close") {
    const { status, data } = await apiFetch<ApiClosePageResponse & { error?: { message: string } }>(
      info,
      "/__api/close",
      {
        method: "POST",
        body: JSON.stringify({ pageId: cmd.pageId }),
      },
    )

    if (status !== 200) {
      console.error(data.error?.message ?? `Failed to close ${cmd.pageId}`)

      return 1
    }

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))
    } else {
      console.log(`closed ${data.pageId} (gen ${data.gen}, saved=${data.saved})`)
    }

    return 0
  }

  if (cmd.kind === "reload") {
    const { status, data } = await apiFetch<ApiReloadPageResponse & { error?: { message: string } }>(
      info,
      "/__api/reload",
      {
        method: "POST",
        body: JSON.stringify({ pageId: cmd.pageId }),
      },
    )

    if (status !== 200) {
      console.error(data.error?.message ?? `Failed to reload ${cmd.pageId}`)

      return 1
    }

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))
    } else {
      console.log(`reloaded ${data.pageId} (${data.skill}, gen ${data.gen}, sha=${data.bundleSha256})`)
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

  if (cmd.kind === "revoke") {
    const { status, data } = await apiFetch<ApiRevokeResponse & { error?: { message: string } }>(
      info,
      "/__api/revoke",
      {
        method: "POST",
        body: JSON.stringify({ skill: cmd.skill }),
      },
    )

    if (status !== 200) {
      console.error(data.error?.message ?? `Failed to revoke ${cmd.skill}`)

      return 1
    }

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))
    } else {
      console.log(`revoked ${data.skill}`)
    }

    return 0
  }

  if (cmd.kind === "diagnose") {
    const query = cmd.pageId ? `?${new URLSearchParams({ pageId: cmd.pageId }).toString()}` : ""
    const { data } = await apiFetch<ApiDiagnoseResponse>(info, `/__api/diagnose${query}`)

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))
    } else {
      console.log(`scope: ${data.pageId ?? "all pages"}`)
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
          pageId: cmd.pageId,
          route: cmd.route,
          full: cmd.flags.full,
        }),
      },
    )

    if (status !== 200) {
      console.error(data.error?.message ?? `Failed to read ${cmd.pageId}`)

      return 1
    }

    if (cmd.flags.json) {
      console.log(JSON.stringify(data, null, 2))
    } else {
      console.log(formatViewRead(`${data.skill} (${data.pageId})`, data.result, data.notices))
    }

    return 0
  }

  if (cmd.kind === "act") {
    if (cmd.flags.gen === undefined) {
      console.error(`Missing --gen <N> for mutating action "${cmd.pageId} ${cmd.handle}"`)

      return 1
    }

    const { data } = await apiFetch<ApiActResponse>(info, "/__api/act", {
      method: "POST",
      body: JSON.stringify({
        pageId: cmd.pageId,
        handle: cmd.handle,
        payload: cmd.payload,
        gen: cmd.flags.gen,
        ...(cmd.route ? { route: cmd.route } : {}),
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
      ...(cmd.flags.gen !== undefined ? { startGen: cmd.flags.gen } : {}),
      steps: cmd.steps,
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
      console.log(`[step ${r.index + 1}] ${formatViewRead(r.step.pageId, r.view)}`)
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
