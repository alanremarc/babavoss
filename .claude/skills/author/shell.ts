// The shell of the author's home as a preview that runs beside the live one: asks scripts/preview.ts to build, start, and stop it

import { hostRefusal } from "babavoss/core"
import type { Host } from "babavoss/contracts"

const SCRIPT = "scripts/preview.ts"

/** The script is asked again once what it said is this old. */
const FRESH_MS = 10_000
const BUILD_TIMEOUT_MS = 300_000

export interface ShellStatus {
  readonly running: boolean
  readonly url?: string
  /** When the shell that runs was built. */
  readonly builtAt?: string
  /** Why it could not be built, started, or asked. */
  readonly failed?: string
}

export interface Shell {
  look(): Promise<ShellStatus>
  /** Builds Studio and the voss of this home, and starts that voss on a spare port. */
  start(): Promise<ShellStatus>
  stop(): Promise<ShellStatus>
}

function statusOf(stdout: string, stderr: string): ShellStatus {
  const line = stdout.trim().split("\n").pop() ?? ""

  try {
    const said = JSON.parse(line) as Record<string, unknown>

    return {
      running: said.running === true,
      ...(typeof said.url === "string" ? { url: said.url } : {}),
      ...(typeof said.builtAt === "string" ? { builtAt: said.builtAt } : {}),
      ...(typeof said.failed === "string" ? { failed: said.failed } : {}),
    }
  } catch {
    return { running: false, failed: stderr.trim().split("\n").pop() || `${SCRIPT} gave no answer` }
  }
}

export function createShell(host: () => Host): Shell {
  let last: { at: number; status: ShellStatus } | null = null

  async function ask(verb: "status" | "start" | "stop"): Promise<ShellStatus> {
    let status: ShellStatus

    try {
      const result = await host().exec({
        command: "bun",
        args: [SCRIPT, verb],
        ...(verb === "status" ? { label: "Look at the shell", kind: "read" as const } : {}),
        ...(verb === "start" ? { label: "Build and run the shell", kind: "run" as const, timeoutMs: BUILD_TIMEOUT_MS } : {}),
        ...(verb === "stop" ? { label: "Stop the shell", kind: "run" as const } : {}),
      })

      status = statusOf(result.stdout, result.stderr)
    } catch (err) {
      status = { running: false, failed: hostRefusal(err) ?? (err instanceof Error ? err.message : String(err)) }
    }
    last = { at: Date.now(), status }

    return status
  }

  return {
    look: async () => (last && Date.now() - last.at < FRESH_MS ? last.status : ask("status")),
    start: () => ask("start"),
    stop: () => ask("stop"),
  }
}
