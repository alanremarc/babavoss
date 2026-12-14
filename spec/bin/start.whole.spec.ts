// `baba start` names the session's page the way every other command does: at the front door that runs, so the address
// it hands the person is the one the next command stands on, and that command does not call it new.
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "bun:test"
import { findFront, frontFile, type Front } from "../../framework/core/runtime/front.ts"
import { offeredName } from "../../framework/core/session.ts"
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
  const door = spawn(process.execPath, [join(checkout, "framework/host/scripts/front.ts")], { env, stdio: "ignore" })

  try {
    await poll(() => existsSync(frontFile(env))).toBe(true)

    const { port, pid } = JSON.parse(readFileSync(frontFile(env), "utf8")) as Front
    const page = `http://127.0.0.1:${port}/${offeredName(session)}/`
    const started = baba(["start"])

    expect(started.status, started.stderr).toBe(0)
    expect(started.stdout).toContain(`page: ${page}`)

    const next = baba(["/"])

    expect(next.status, next.stderr).toBe(0)
    expect(next.stdout).not.toContain("a new address")
    expect(next.stdout).not.toContain("page:")
    expect(findFront(env)?.pid).toBe(pid)
  } finally {
    baba(["sleep"])
    door.kill("SIGTERM")
    rmSync(root, { recursive: true, force: true })
  }
}, 60_000)
