// Minimal newline-delimited JSON-RPC client for driving `baba mcp` over stdio in tests

import { BABA_BIN } from "./go-daemon.ts"

interface RpcReply {
  readonly id: number
  readonly result?: unknown
  readonly error?: { readonly code: number; readonly message: string }
}

export interface ToolResult {
  readonly isError?: boolean
  readonly content: readonly { readonly type: string; readonly text: string }[]
  readonly structuredContent?: unknown
}

export interface McpTestClient {
  readonly request: (method: string, params?: unknown) => Promise<unknown>
  readonly callTool: (name: string, args: Record<string, unknown>) => Promise<ToolResult>
  readonly stop: () => Promise<number>
}

export function startMcp(options: { readonly home: string; readonly project: string }): McpTestClient {
  const proc = Bun.spawn([BABA_BIN, "mcp", "--home", options.home, "--project", options.project], {
    env: { ...process.env, HOME: options.home, SURFACE_HOME: options.home, SURFACE_PORT: "0", SURFACE_HEADLESS: "qjs" },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "inherit",
  })
  const pending = new Map<number, (reply: RpcReply) => void>()
  let nextId = 0

  void (async () => {
    const decoder = new TextDecoder()
    let buffered = ""
    const reader = proc.stdout.getReader()
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      buffered += decoder.decode(part.value, { stream: true })
      const lines = buffered.split("\n")
      buffered = lines.pop() ?? ""
      for (const line of lines) {
        const reply = JSON.parse(line) as RpcReply
        pending.get(reply.id)?.(reply)
        pending.delete(reply.id)
      }
    }
  })()

  function send(message: unknown): void {
    proc.stdin.write(`${JSON.stringify(message)}\n`)
    proc.stdin.flush()
  }

  async function request(method: string, params: unknown = {}): Promise<unknown> {
    nextId += 1
    const id = nextId
    const reply = new Promise<RpcReply>((resolve) => pending.set(id, resolve))
    send({ jsonrpc: "2.0", id, method, params })
    const { result, error } = await reply
    if (error) {
      throw new Error(`${error.code} ${error.message}`)
    }

    return result
  }

  return {
    request,
    callTool: async (name, args) => (await request("tools/call", { name, arguments: args })) as ToolResult,
    stop: async () => {
      proc.stdin.end()

      return proc.exited
    },
  }
}
