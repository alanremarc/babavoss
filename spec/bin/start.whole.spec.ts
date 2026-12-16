// `baba start` names the session's page the way every other command does: at its own port at the front door that runs, so
// the address it hands the person is the one the next command stands on, and that command does not call it new.
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "bun:test"
import { findFront, frontFile, type Front } from "../../host/runtime/front.ts"
import { offeredName, saidName } from "../../core/session.ts"
import { poll } from "../support/poll.ts"

const checkout = fileURLToPath(new URL("../..", import.meta.url))

test("with a front door up, baba start prints the front door's address, and the next command does not call it new", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "baba-start-")))
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: root,
    BABAVOSS_HOME: join(root, ".baba"),
    BABAVOSS_PORT: "0",
    BABAVOSS_DEV: "0",
    CLAUDE_CODE_SESSION_ID: "",
    CODEX_THREAD_ID: "",
    ANTIGRAVITY_CONVERSATION_ID: "",
  }
  const session = "start-sess"
  const baba = (args: string[]) => {
    return spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), "--session", session, ...args], { cwd: root, encoding: "utf8", env })
  }
  const door = spawn(process.execPath, [join(checkout, "host/shell/scripts/front.ts")], { env, stdio: "ignore" })

  try {
    await poll(() => existsSync(frontFile(env))).toBe(true)

    const { port, pid } = JSON.parse(readFileSync(frontFile(env), "utf8")) as Front
    const started = baba(["start"])
    const rows = (await (await fetch(`http://127.0.0.1:${port}/_front/sessions`)).json()) as { sessions: { name: string; port?: number }[] }
    const own = rows.sessions.find((row) => row.name === offeredName(session))?.port

    expect(started.status, started.stderr).toBe(0)
    expect(own).toBeGreaterThan(0)
    expect(started.stdout).toContain(`page: http://127.0.0.1:${own}/  ${saidName(offeredName(session))}, a new address`)

    const next = baba(["/"])

    expect(next.status, next.stderr).toBe(0)
    expect(next.stdout).not.toContain("a new address")
    expect(next.stdout).not.toContain("page:")
    expect(findFront(env)?.pid).toBe(pid)

    // An update moved the session's entry: the next command wakes it with its own, and the session keeps that one.
    const registry = join(env.BABAVOSS_HOME!, "sessions", session, "open.json")
    const kept = JSON.parse(readFileSync(registry, "utf8")) as { baba: { entry: string } }

    expect(baba(["sleep"]).status).toBe(0)
    writeFileSync(registry, JSON.stringify({ ...kept, baba: { ...kept.baba, entry: join(root, "moved/open.ts") } }))

    const woken = baba(["/"])

    expect(woken.status, woken.stderr).toBe(0)
    expect((JSON.parse(readFileSync(registry, "utf8")) as { baba: { entry: string } }).baba.entry).toBe(kept.baba.entry)
  } finally {
    baba(["sleep"])
    door.kill("SIGTERM")
    rmSync(root, { recursive: true, force: true })
  }
}, 60_000)

test("baba start whose reader stops after the first line, as `| head -1` does, exits 0 and prints no stack trace", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "baba-start-pipe-")))
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: root,
    BABAVOSS_HOME: join(root, ".baba"),
    BABAVOSS_PORT: "0",
    BABAVOSS_DEV: "0",
    CLAUDE_CODE_SESSION_ID: "",
    CODEX_THREAD_ID: "",
    ANTIGRAVITY_CONVERSATION_ID: "",
  }
  const session = "start-pipe"
  const baba = (args: string[]) => {
    return spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), "--session", session, ...args], { cwd: root, encoding: "utf8", env })
  }
  const door = spawn(process.execPath, [join(checkout, "host/shell/scripts/front.ts")], { env, stdio: "ignore" })

  try {
    await poll(() => existsSync(frontFile(env))).toBe(true)

    const started = spawn(process.execPath, [join(checkout, "bin/baba.ts"), "--session", session, "start"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] })
    let first = ""
    let stderr = ""

    started.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()))
    started.stdout.on("data", (chunk: Buffer) => {
      first += chunk.toString()
      if (first.includes("\n")) started.stdout.destroy()
    })

    const code = await new Promise<number | null>((done) => started.on("exit", done))

    expect(first.split("\n")[0]).toStartWith("page: ")
    expect(stderr).not.toContain("EPIPE")
    expect(stderr).not.toContain("    at ")
    expect(code, stderr).toBe(0)
  } finally {
    baba(["sleep"])
    door.kill("SIGTERM")
    rmSync(root, { recursive: true, force: true })
  }
}, 60_000)
