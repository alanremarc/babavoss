// Runs this checkout's shell beside the live one: builds Studio and the voss, and starts that voss on a spare port with its own data

import { spawn } from "node:child_process"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { openSync } from "node:fs"
import { join } from "node:path"
import { buildStudioAssetsToEmbed } from "./build-studio.ts"
import { REPO_ROOT } from "./build-utils.ts"

/** Everything of the preview lies here, where git does not look. */
const DIR = join(REPO_ROOT, ".local", "preview")
const BIN = join(DIR, "baba")
const DATA = join(DIR, "data")
const STATUS = join(DIR, "status.json")
const ENV = {
  ...process.env,
  BABAVOSS_DATA: DATA,
  BABAVOSS_PORT: "0",
  BABAVOSS_MODE: "temporary",
  XDG_CONFIG_HOME: join(DIR, "config"),
}

export interface PreviewStatus {
  readonly running: boolean
  readonly url?: string
  readonly pid?: number
  /** When the shell that runs was built. */
  readonly builtAt?: string
  /** What stopped the last start. */
  readonly failed?: string
}

async function run(command: string, args: readonly string[], env: NodeJS.ProcessEnv = ENV): Promise<void> {
  const child = Bun.spawn([command, ...args], { cwd: REPO_ROOT, env, stdout: "pipe", stderr: "pipe" })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])

  if (code !== 0) {
    throw new Error(`${command} ${args[0] ?? ""} failed: ${(err || out).trim().split("\n").slice(-6).join("\n")}`)
  }
}

async function saved(): Promise<PreviewStatus> {
  try {
    return JSON.parse(await readFile(STATUS, "utf8")) as PreviewStatus
  } catch {
    return { running: false }
  }
}

async function answers(url: string | undefined): Promise<boolean> {
  try {
    return url !== undefined && (await fetch(`${url}__api/ping`, { signal: AbortSignal.timeout(1500) })).ok
  } catch {
    return false
  }
}

async function status(): Promise<PreviewStatus> {
  const last = await saved()

  return last.running && !(await answers(last.url)) ? { ...last, running: false } : last
}

async function stop(): Promise<PreviewStatus> {
  const last = await saved()

  if (last.pid !== undefined && (await answers(last.url))) {
    try {
      process.kill(last.pid, "SIGTERM")
    } catch {
      // It ended on its own.
    }
    for (let i = 0; i < 50 && (await answers(last.url)); i += 1) {
      await Bun.sleep(100)
    }
  }
  const next: PreviewStatus = { running: false, ...(last.builtAt ? { builtAt: last.builtAt } : {}) }

  await mkdir(DIR, { recursive: true })
  await writeFile(STATUS, JSON.stringify(next, null, 2))

  return next
}

async function start(): Promise<PreviewStatus> {
  await stop()
  await mkdir(join(DIR, "gotmp"), { recursive: true })
  try {
    await buildStudioAssetsToEmbed()
    await run("go", ["build", "-ldflags=-s -w", "-o", BIN, "./backend/cmd/baba"], { ...ENV, CGO_ENABLED: "0", GOTMPDIR: join(DIR, "gotmp") })
    await rm(join(DATA, "runtime", "voss.json"), { force: true })

    const log = openSync(join(DIR, "voss.log"), "a")
    const voss = spawn(BIN, ["voss", "start", "--foreground", "--data", DATA, "--port", "0"], {
      cwd: REPO_ROOT,
      env: ENV,
      detached: true,
      stdio: ["ignore", log, log],
    })

    voss.unref()
    let url: string | undefined

    for (let i = 0; i < 100 && url === undefined; i += 1) {
      await Bun.sleep(100)
      try {
        const info = JSON.parse(await readFile(join(DATA, "runtime", "voss.json"), "utf8")) as { pid: number; port: number }

        if (info.pid === voss.pid && (await answers(`http://localhost:${info.port}/`))) {
          url = `http://localhost:${info.port}/`
        }
      } catch {
        // Not written yet.
      }
    }
    if (url === undefined || voss.pid === undefined) {
      throw new Error("the voss did not start: see .local/preview/voss.log")
    }
    // The checkout is the one home of its preview.
    await run(BIN, ["open", "--home", REPO_ROOT])
    const next: PreviewStatus = { running: true, url, pid: voss.pid, builtAt: new Date().toISOString() }

    await writeFile(STATUS, JSON.stringify(next, null, 2))

    return next
  } catch (err) {
    const next: PreviewStatus = { running: false, failed: err instanceof Error ? err.message : String(err) }

    await writeFile(STATUS, JSON.stringify(next, null, 2))

    return next
  }
}

if (import.meta.main) {
  const verb = process.argv[2]
  const result = verb === "start" ? await start() : verb === "stop" ? await stop() : verb === "status" ? await status() : null

  if (result === null) {
    console.error("usage: bun scripts/preview.ts start|stop|status")
    process.exit(2)
  }
  console.log(JSON.stringify(result))
  process.exit(result.failed ? 1 : 0)
}
