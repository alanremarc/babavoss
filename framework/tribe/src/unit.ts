// The front door as a service of the person's own: a systemd user unit on Linux, a launchd agent on macOS, that starts it
// at login and again where it ends by a failure, which is how a newer front door takes an older one's place
// (core/runtime/front.ts). `baba service` installs it, `baba service remove` takes it away.
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { homedir, userInfo } from "node:os"
import { dirname, join, resolve } from "node:path"
import { spawnSync } from "node:child_process"
import { setTimeout as sleep } from "node:timers/promises"
import { FRONT_HEADER, FRONT_ROUTE, findFront, frontLog, frontPort, type Front } from "../../core/runtime/front.ts"

export const UNIT = "baba.service"
export const LABEL = "org.babavoss.front"

/** The service's file, what it holds, and the commands that start it and take it away, each an argv. */
export type Unit = { file: string; text: string; start: string[][]; stop: string[][] }

export type UnitOptions = {
  platform?: NodeJS.Platform
  /** The person's home directory, and their numeric id, which launchd names their session by. */
  home?: string
  uid?: number
  /** The bun that runs the front door, and its entry (scripts/front.ts). */
  bun: string
  entry: string
  env?: NodeJS.ProcessEnv
}

/** What the service's process is given: that it is managed, the path commands are found on, and a home that is not the usual. */
const given = (env: NodeJS.ProcessEnv, home: string): Record<string, string> => ({
  BABAVOSS_SERVICE: "1",
  ...(env.PATH && { PATH: env.PATH }),
  ...(env.BABAVOSS_HOME && resolve(env.BABAVOSS_HOME) !== join(home, ".baba") && { BABAVOSS_HOME: resolve(env.BABAVOSS_HOME) }),
  ...(env.BABAVOSS_PORT && { BABAVOSS_PORT: env.BABAVOSS_PORT }),
  ...(env.BABAVOSS_SETTINGS && { BABAVOSS_SETTINGS: resolve(env.BABAVOSS_SETTINGS) }),
})

/** A word of a systemd unit: quoted, with what systemd would expand or end the quote at escaped. */
const word = (text: string) => `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%").replaceAll("$", "$$$$")}"`
const xml = (text: string) => text.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)

/** The service for this platform; undefined where there is none to write, which is anywhere but Linux and macOS. */
export function unitOf(options: UnitOptions): Unit | undefined {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const vars = given(env, home)
  const log = frontLog(env.BABAVOSS_HOME ? env : { ...env, BABAVOSS_HOME: join(home, ".baba") })

  if (platform === "linux") {
    const file = join(env.XDG_CONFIG_HOME || join(home, ".config"), "systemd", "user", UNIT)
    const text = [
      "[Unit]",
      "Description=Baba Voss front door: the person's address for every session",
      "Documentation=https://babavoss.org",
      "",
      "[Service]",
      `ExecStart=${word(options.bun)} ${word(options.entry)}`,
      ...Object.entries(vars).map(([name, value]) => `Environment=${word(`${name}=${value}`)}`),
      `StandardError=append:${log}`,
      "Restart=on-failure",
      "RestartSec=1",
      "",
      "[Install]",
      "WantedBy=default.target",
      "",
    ].join("\n")

    return {
      file,
      text,
      start: [
        ["systemctl", "--user", "daemon-reload"],
        ["systemctl", "--user", "enable", UNIT],
        ["systemctl", "--user", "restart", UNIT],
      ],
      stop: [
        ["systemctl", "--user", "disable", "--now", UNIT],
        ["systemctl", "--user", "daemon-reload"],
      ],
    }
  }
  if (platform === "darwin") {
    const file = join(home, "Library", "LaunchAgents", `${LABEL}.plist`)
    const domain = `gui/${options.uid ?? userInfo().uid}`
    const strings = (values: string[]) => values.map((value) => `<string>${xml(value)}</string>`).join("")
    const pairs = Object.entries(vars)
      .map(([name, value]) => `<key>${xml(name)}</key><string>${xml(value)}</string>`)
      .join("")
    const text = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      "<dict>",
      `  <key>Label</key><string>${LABEL}</string>`,
      `  <key>ProgramArguments</key><array>${strings([options.bun, options.entry])}</array>`,
      `  <key>EnvironmentVariables</key><dict>${pairs}</dict>`,
      "  <key>RunAtLoad</key><true/>",
      "  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>",
      `  <key>StandardErrorPath</key><string>${xml(log)}</string>`,
      "</dict>",
      "</plist>",
      "",
    ].join("\n")

    return { file, text, start: [["launchctl", "bootstrap", domain, file]], stop: [["launchctl", "bootout", `${domain}/${LABEL}`]] }
  }

  return undefined
}

type Run = (argv: string[]) => { status: number | null; stderr: string }

const ran: Run = (argv) => {
  const result = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"], timeout: 15_000 })

  return { status: result.error ? 1 : result.status, stderr: result.error?.message ?? result.stderr }
}

/** Asks the front door that runs to leave, and waits until it has: the service's own then takes the home. */
async function retire(front: Front | undefined, env: NodeJS.ProcessEnv): Promise<void> {
  if (!front) return
  await fetch(`http://127.0.0.1:${front.port}${FRONT_ROUTE}/stop`, {
    method: "POST",
    headers: { [FRONT_HEADER]: front.token },
    signal: AbortSignal.timeout(1000),
  }).catch(() => {})
  for (const until = Date.now() + 3000; Date.now() < until && findFront(env)?.pid === front.pid; ) await sleep(50)
}

/**
 * Installs the service and starts it: the front door that runs by a command's start leaves first, so the service's own is
 * the one that answers. Returns the file written and the front door once it is up; throws with what the service manager said.
 */
export async function installService(options: UnitOptions, run: Run = ran): Promise<{ file: string; front?: Front }> {
  const env = options.env ?? process.env
  const unit = unitOf(options)

  if (!unit) throw new Error(`no service is written on ${options.platform ?? process.platform}: the front door starts with the first baba command`)
  if (frontPort(env) === undefined) throw new Error("this home has no front door: name its port with BABAVOSS_PORT")
  mkdirSync(dirname(unit.file), { recursive: true })
  writeFileSync(unit.file, unit.text)
  // launchd does not load a service it holds again: the one before is taken away first, where there was one.
  if (unit.file.endsWith(".plist")) for (const argv of unit.stop) run(argv)
  await retire(findFront(env), env)
  for (const argv of unit.start) {
    const done = run(argv)

    if (done.status !== 0) throw new Error(`${argv.join(" ")} failed: ${done.stderr.trim() || `status ${done.status}`}`)
  }
  for (const until = Date.now() + 8000; Date.now() < until; await sleep(100)) {
    const front = findFront(env)

    if (front?.managed) return { file: unit.file, front }
  }

  return { file: unit.file }
}

/** Takes the service away: stopped, no longer started at login, its file removed. The front door then starts by a command again. */
export function removeService(options: UnitOptions, run: Run = ran): { file: string } {
  const unit = unitOf(options)

  if (!unit) throw new Error(`no service is written on ${options.platform ?? process.platform}`)
  for (const argv of unit.stop) run(argv)
  rmSync(unit.file, { force: true })

  return { file: unit.file }
}
