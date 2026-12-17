// Cross-platform OS user-service adapter (systemd --user on Linux, launchd on macOS) for opt-in BabaShell auto-boot

import { existsSync } from "node:fs"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { homedir, userInfo } from "node:os"
import { dirname, join, resolve } from "node:path"
import { spawnSync } from "node:child_process"
import type { HostRunMode, HostServiceManager, ServiceStatus } from "../contracts/index.ts"

export const SERVICE_UNIT_NAME = "babashell.service"
export const SERVICE_LAUNCHD_LABEL = "org.babavoss.babashell"

export interface ServiceCommandResult {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
}

export type ServiceCommandRunner = (argv: readonly string[]) => ServiceCommandResult

export interface ServiceUnitSpec {
  readonly platform: "linux" | "darwin"
  readonly manager: "systemd" | "launchd"
  readonly file: string
  readonly text: string
  readonly start: readonly (readonly string[])[]
  readonly stop: readonly (readonly string[])[]
  readonly restart: readonly (readonly string[])[]
  readonly isActive: readonly string[]
}

export interface BuildServiceUnitOptions {
  readonly platform?: NodeJS.Platform
  readonly home?: string
  readonly uid?: number
  readonly bun: string
  readonly entry: string
  readonly surfaceHome: string
  readonly port: number
  readonly projectDir?: string
  readonly env?: NodeJS.ProcessEnv
}

export function isRunningAsService(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SURFACE_SERVICE === "1"
}

export function detectRunMode(env: NodeJS.ProcessEnv = process.env): HostRunMode {
  return isRunningAsService(env) ? "service" : "ephemeral"
}

function systemdWord(text: string): string {
  return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%").replaceAll("$", "$$$$")}"`
}

function escapeXml(text: string): string {
  return text.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)
}

function serviceEnvVars(options: BuildServiceUnitOptions): Record<string, string> {
  const env = options.env ?? process.env
  const vars: Record<string, string> = {
    SURFACE_SERVICE: "1",
    SURFACE_HOME: resolve(options.surfaceHome),
    SURFACE_PORT: String(options.port),
  }

  if (env.PATH) {
    vars.PATH = env.PATH
  }

  return vars
}

export function buildServiceUnit(options: BuildServiceUnitOptions): ServiceUnitSpec | null {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const vars = serviceEnvVars(options)
  const logFile = join(resolve(options.surfaceHome), "daemon.log")
  const argv = [
    options.bun,
    options.entry,
    "--home",
    resolve(options.surfaceHome),
    "--port",
    String(options.port),
    ...(options.projectDir ? ["--project", resolve(options.projectDir)] : []),
  ]

  if (platform === "linux") {
    const file = join(env.XDG_CONFIG_HOME || join(home, ".config"), "systemd", "user", SERVICE_UNIT_NAME)
    const text = [
      "[Unit]",
      "Description=BabaShell host daemon for Agent Skill surfaces",
      "After=network.target",
      "",
      "[Service]",
      `ExecStart=${argv.map(systemdWord).join(" ")}`,
      ...Object.entries(vars).map(([k, v]) => `Environment=${systemdWord(`${k}=${v}`)}`),
      `StandardOutput=append:${logFile}`,
      `StandardError=append:${logFile}`,
      "Restart=on-failure",
      "RestartSec=1",
      "",
      "[Install]",
      "WantedBy=default.target",
      "",
    ].join("\n")

    return {
      platform: "linux",
      manager: "systemd",
      file,
      text,
      start: [
        ["systemctl", "--user", "daemon-reload"],
        ["systemctl", "--user", "enable", SERVICE_UNIT_NAME],
        ["systemctl", "--user", "restart", SERVICE_UNIT_NAME],
      ],
      stop: [
        ["systemctl", "--user", "disable", "--now", SERVICE_UNIT_NAME],
        ["systemctl", "--user", "daemon-reload"],
      ],
      restart: [["systemctl", "--user", "restart", SERVICE_UNIT_NAME]],
      isActive: ["systemctl", "--user", "is-active", SERVICE_UNIT_NAME],
    }
  }

  if (platform === "darwin") {
    const file = join(home, "Library", "LaunchAgents", `${SERVICE_LAUNCHD_LABEL}.plist`)
    const uid = options.uid ?? userInfo().uid
    const domain = `gui/${uid}`
    const argXml = argv.map((v) => `<string>${escapeXml(v)}</string>`).join("")
    const envXml = Object.entries(vars)
      .map(([k, v]) => `<key>${escapeXml(k)}</key><string>${escapeXml(v)}</string>`)
      .join("")
    const text = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      "<dict>",
      `  <key>Label</key><string>${SERVICE_LAUNCHD_LABEL}</string>`,
      `  <key>ProgramArguments</key><array>${argXml}</array>`,
      `  <key>EnvironmentVariables</key><dict>${envXml}</dict>`,
      "  <key>RunAtLoad</key><true/>",
      "  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>",
      `  <key>StandardOutPath</key><string>${escapeXml(logFile)}</string>`,
      `  <key>StandardErrorPath</key><string>${escapeXml(logFile)}</string>`,
      "</dict>",
      "</plist>",
      "",
    ].join("\n")

    return {
      platform: "darwin",
      manager: "launchd",
      file,
      text,
      start: [["launchctl", "bootstrap", domain, file]],
      stop: [["launchctl", "bootout", `${domain}/${SERVICE_LAUNCHD_LABEL}`]],
      restart: [["launchctl", "kickstart", "-k", `${domain}/${SERVICE_LAUNCHD_LABEL}`]],
      isActive: ["launchctl", "print", `${domain}/${SERVICE_LAUNCHD_LABEL}`],
    }
  }

  return null
}

const defaultRunner: ServiceCommandRunner = (argv) => {
  const res = spawnSync(argv[0]!, [...argv.slice(1)], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 15_000,
  })

  return {
    status: res.error ? 1 : res.status,
    stdout: res.stdout ?? "",
    stderr: res.error ? res.error.message : (res.stderr ?? ""),
  }
}

export interface OsHostServiceManagerOptions extends BuildServiceUnitOptions {
  readonly run?: ServiceCommandRunner
  readonly beforeStart?: () => Promise<void>
}

export class OsHostServiceManager implements HostServiceManager {
  private readonly options: OsHostServiceManagerOptions
  private readonly run: ServiceCommandRunner

  constructor(options: OsHostServiceManagerOptions) {
    this.options = options
    this.run = options.run ?? defaultRunner
  }

  private get spec(): ServiceUnitSpec | null {
    return buildServiceUnit(this.options)
  }

  async inspect(): Promise<ServiceStatus> {
    const spec = this.spec

    if (!spec) {
      return {
        supported: false,
        platform: "unsupported",
        manager: "none",
        installed: false,
        active: false,
        installCommand: "baba service install",
        removeCommand: "baba service remove",
      }
    }

    const installed = existsSync(spec.file)
    let active = false

    if (installed) {
      const check = this.run(spec.isActive)
      active = check.status === 0
    }

    return {
      supported: true,
      platform: spec.platform,
      manager: spec.manager,
      installed,
      active,
      unitFile: spec.file,
      installCommand: "baba service install",
      removeCommand: "baba service remove",
    }
  }

  async install(): Promise<{ readonly unitFile: string; readonly service: ServiceStatus }> {
    const spec = this.spec

    if (!spec) {
      throw new Error(`Auto-start user services are only supported on Linux (systemd) and macOS (launchd)`)
    }

    if (this.options.port <= 0) {
      throw new Error("Cannot install auto-start service on an ephemeral port (0); specify a fixed port such as 7777")
    }

    await mkdir(dirname(spec.file), { recursive: true })
    await writeFile(spec.file, spec.text, "utf8")

    if (spec.platform === "darwin") {
      for (const argv of spec.stop) {
        this.run(argv)
      }
    }

    if (this.options.beforeStart) {
      await this.options.beforeStart()
    }

    for (const argv of spec.start) {
      const res = this.run(argv)

      if (res.status !== 0) {
        throw new Error(`${argv.join(" ")} failed: ${res.stderr.trim() || `exit ${res.status}`}`)
      }
    }

    const service = await this.inspect()

    return { unitFile: spec.file, service }
  }

  async remove(): Promise<{ readonly unitFile?: string; readonly service: ServiceStatus }> {
    const spec = this.spec

    if (!spec) {
      throw new Error("Auto-start user services are only supported on Linux (systemd) and macOS (launchd)")
    }

    for (const argv of spec.stop) {
      this.run(argv)
    }

    await rm(spec.file, { force: true })
    const service = await this.inspect()

    return { unitFile: spec.file, service }
  }

  async restart(): Promise<void> {
    const spec = this.spec

    if (!spec) {
      throw new Error("No OS service configured on this platform")
    }

    for (const argv of spec.restart) {
      const res = this.run(argv)

      if (res.status !== 0) {
        throw new Error(`${argv.join(" ")} failed: ${res.stderr.trim() || `exit ${res.status}`}`)
      }
    }
  }
}
