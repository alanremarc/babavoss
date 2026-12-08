// Antigravity's adapter. Set up: baba's skill in .agents/skills/baba (shared with Codex) and baba's hooks under the named
// entry "babavoss" in .agents/hooks.json, among the person's own named hooks, through setup.ts's backup and atomic write
// checks. Hooks: Antigravity's camelCase JSON input and JSON output (`injectSteps` with `systemMessage`, or `{}` when
// nothing is added). Because Antigravity's PostToolUse returns `{}` and cannot inject context, PreInvocation carries both
// turn-start updates (invocationNum === 0) and mid-turn notices (invocationNum > 0). Run: a long-lived headless `agy`
// process, replaced on the next message after an interrupt to resume the conversation. The session has its own home and reaches
// the person's login by a link (macOS keychain, Linux keyring, ADC) or GEMINI_API_KEY. It hands on nothing of the account's.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import type { Json } from "../surface/view.ts"
import { cleanEnv, jsonLines, redact, scrub, sessionEnv, WORD } from "./claude.ts"
import { NONE, type Adapter, type Harness, type HarnessEvent, type Keep, type Loaded, type Session, type SetUp, type Start, type Tokens } from "./harness.ts"
import { installedSkill, installSkill, uninstallSkill } from "./setup.ts"

export type AntigravityOptions = Record<never, never>

const SKILL = ".agents/skills/baba"

type O = { [key: string]: Json | undefined }
const obj = (value: Json | undefined): O => (value && typeof value === "object" && !Array.isArray(value) ? value : {})
const str = (value: Json | undefined): string => (typeof value === "string" ? value : "")
const num = (value: Json | undefined): number => (typeof value === "number" ? value : 0)
const list = (value: Json | undefined): Json[] => (Array.isArray(value) ? value : [])
const names = (value: Json | undefined): string[] => list(value).map((v) => str(v) || str(obj(v).name)).filter(Boolean)

/** Cumulative counters from `agy --output-format stream-json`, so each turn's `result` diffs against the last. */
export type StreamState = {
  model: string
  buffers: Map<number, string>
  seenTools: Set<string>
  turnCalls: number
  prevTokens: Tokens
  prevMs: number
}

export const streamState = (model = ""): StreamState => ({
  model,
  buffers: new Map(),
  seenTools: new Set(),
  turnCalls: 0,
  prevTokens: { ...NONE },
  prevMs: 0,
})

const usageOf = (value: Json | undefined): Tokens => {
  const u = obj(value)

  return {
    input: num(u.input_tokens),
    cache_write: num(u.cache_write_tokens),
    cache_read: num(u.cache_read_tokens),
    output: num(u.output_tokens),
  }
}

/**
 * The framework's events in one line of `agy --output-format stream-json`, with `state` holding the streaming reply
 * buffers and cumulative turn counters. Account identifiers and addresses are scrubbed before anything is returned.
 */
export function antigravityEvents(line: Json, state: StreamState = streamState()): HarnessEvent[] {
  const e = obj(scrub(line))
  const event = str(e.event)

  if (event === "init") {
    const init = obj(e.init)
    const loaded: Loaded = {
      model: str(init.model) || state.model,
      cwd: str(init.cwd),
      tools: names(init.tools),
      skills: [],
      plugins: [],
      mcp: [],
      commands: [],
    }

    return [{ kind: "started", session: str(e.conversation_id), loaded }]
  }
  if (event === "step_update") {
    const u = obj(e.step_update)
    const index = num(u.step_index)
    const step = str(u.step_type)
    const status = str(u.state)

    if (step === "agent_response") {
      const text = (state.buffers.get(index) ?? "") + str(u.text_delta)

      if (status !== "DONE") {
        state.buffers.set(index, text)

        return []
      }
      state.buffers.delete(index)

      return text ? [{ kind: "reply", text }] : []
    }
    if (step === "tool") {
      const info = obj(u.tool_info)
      const tool = str(info.name) || str(u.tool_name)
      const id = `step-${index}`
      const found: HarnessEvent[] = []

      if (tool && !state.seenTools.has(id)) {
        const params = obj(info.parameters)
        const input = tool === "run_command" ? str(params.CommandLine) : JSON.stringify(params)

        state.seenTools.add(id)
        state.turnCalls++
        found.push({ kind: "call", id, tool, input, word: tool === "run_command" && WORD.test(input) })
      }
      if (status === "DONE") {
        const err = obj(info.error)
        const failed = !!(str(err.type) || str(err.message))
        const text = failed ? [str(err.type), str(err.message)].filter(Boolean).join(": ") : str(info.output)

        found.push({ kind: "result", id, text, ...(failed && { error: true }) })
      }

      return found
    }

    return []
  }
  if (event === "result") {
    const r = obj(e.result)
    const status = str(r.status)
    const ok = status === "SUCCESS"
    const totalUsage = usageOf(r.usage)
    const totalMs = Math.round(num(r.duration_seconds) * 1000)
    const tokens: Tokens = {
      input: Math.max(0, totalUsage.input - state.prevTokens.input),
      cache_write: Math.max(0, totalUsage.cache_write - state.prevTokens.cache_write),
      cache_read: Math.max(0, totalUsage.cache_read - state.prevTokens.cache_read),
      output: Math.max(0, totalUsage.output - state.prevTokens.output),
    }
    const ms = Math.max(0, totalMs - state.prevMs)
    const calls = state.turnCalls

    state.prevTokens = totalUsage
    state.prevMs = totalMs
    state.turnCalls = 0
    state.buffers.clear()

    return [
      {
        kind: "turn",
        ok,
        text: ok ? "" : [status, str(r.error)].filter(Boolean).join(": "),
        tokens,
        total: 0,
        ms,
        calls,
      },
    ]
  }

  return []
}

/**
 * What a headless session is started with: persistent NDJSON stdin/stdout, permissions bypassed, and session-only settings
 * trusting the project and keeping the terminal sandbox off so baba's command reaches its loopback runtime.
 */
export const antigravityArgs = ({ project, model }: Pick<Start, "project" | "model">, settings: Record<string, unknown> = {}): string[] => [
  "agy",
  ...["--input-format", "stream-json", "--output-format", "stream-json"],
  ...(model ? ["--model", model] : []),
  "--dangerously-skip-permissions",
  ...["--settings", JSON.stringify({ trustedWorkspaces: [project], enableTerminalSandbox: false, toolPermission: "always-proceed", ...settings })],
]

/** Where the login is in the person's home, and where its link goes in a session's: macOS uses the login keychain, Linux the keyring. */
const LOGINS = [
  { path: "Library/Keychains", how: "the person's login keychain, linked", platform: "darwin" as const },
  { path: ".local/share/keyrings", how: "the person's keyring, linked", platform: "linux" as const },
]
const ADC = ".config/gcloud/application_default_credentials.json"

const link = (from: string, to: string) => {
  mkdirSync(dirname(to), { recursive: true })
  if (!lstatSync(to, { throwIfNoEntry: false })) symlinkSync(realpathSync(from), to)
}

/** Antigravity CLI (`agy`), with the person's home `own`: the one its login is reached from, by a link and never a copy. */
export function antigravityCli(own: string = homedir(), platform: NodeJS.Platform = process.platform): Harness {
  const linkable = LOGINS.filter((login) => login.platform === platform)

  return {
    name: "antigravity",
    home(home) {
      const cli = join(home, ".gemini/antigravity-cli")

      mkdirSync(cli, { recursive: true })
      if (cleanEnv().AGY_ADC_AUTH === "true") {
        const from = join(own, ADC)

        if (existsSync(from)) link(from, join(home, ADC))

        return "AGY_ADC_AUTH, from the environment"
      }
      for (const login of linkable) {
        const from = join(own, login.path)

        if (!existsSync(from)) continue
        link(from, join(home, login.path))

        return login.how
      }
      if (cleanEnv().GEMINI_API_KEY) {
        writeFileSync(join(cli, "settings.json"), `${JSON.stringify({ modelProvider: "gemini" }, null, 2)}\n`)

        return "GEMINI_API_KEY, from the environment"
      }

      return "none found: the session is not logged in"
    },
    release(home) {
      for (const path of [...LOGINS.map((l) => l.path), ADC]) {
        const at = join(home, path)

        // Only a link is taken back, never what it points at.
        if (lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(at)
      }

      const cli = join(home, ".gemini/antigravity-cli")

      // Keep brain/ transcripts; take back caches, settings and account state.
      if (!existsSync(cli)) return
      for (const entry of readdirSync(cli)) if (entry !== "brain") rmSync(join(cli, entry), { recursive: true, force: true })
    },
    start: (options) => spawnAntigravity(options),
  }
}

function spawnAntigravity(options: Start): Session {
  const project = existsSync(options.project) ? realpathSync(options.project) : options.project
  const settingsFile = join(options.home, ".gemini/antigravity-cli/settings.json")
  let extra: Record<string, unknown> = {}

  try {
    if (existsSync(settingsFile)) extra = JSON.parse(readFileSync(settingsFile, "utf8")) as Record<string, unknown>
  } catch {}

  const env = { ...sessionEnv(options.home), GEMINI_HOME: join(options.home, ".gemini") }
  const queue: (HarnessEvent | undefined)[] = []
  const waiting: string[] = []
  let wake: (() => void) | undefined
  let child: Bun.Subprocess<"pipe", "pipe", "pipe"> | undefined
  let conversation: string | undefined
  let running = false
  let interrupted = false
  let ending = false
  const push = (event: HarnessEvent | undefined) => {
    queue.push(event)
    wake?.()
  }
  const finish = (code: number | null, stderr: string) => {
    ending = true
    waiting.length = 0
    push({ kind: "ended", code, stderr: redact(stderr.trim()) })
    push(undefined)
  }

  function launch() {
    const args = antigravityArgs({ project, model: options.model }, extra)
    const current = Bun.spawn(conversation ? [...args, "--conversation", conversation] : args, {
      cwd: options.project, env, stdin: "pipe", stdout: "pipe", stderr: "pipe",
    })
    const stderr = new Response(current.stderr).text()
    const state = streamState(options.model)

    child = current
    void (async () => {
      for await (const line of jsonLines(current.stdout)) {
        for (const event of antigravityEvents(line, state)) {
          if (event.kind === "started" && event.session) conversation ??= event.session
          if (event.kind === "turn") running = false
          push(event)
          if (event.kind === "turn") sendNext()
        }
      }

      const code = await current.exited
      const error = await stderr

      child = undefined
      if (interrupted && conversation && !ending) {
        if (running) push({ kind: "turn", ok: false, text: "interrupted", tokens: NONE, total: 0, ms: 0, calls: state.turnCalls })
        running = false
        interrupted = false
        sendNext()
      } else finish(code, error)
    })()

    return current
  }

  function sendNext() {
    if (ending || running || interrupted || !waiting.length) return

    try {
      const current = child ?? launch()
      const text = waiting.shift()!

      running = true
      current.stdin.write(`${JSON.stringify({ event: "user", message: { content: text } })}\n`)
      current.stdin.flush()
      push({ kind: "message", text })
    } catch (error) {
      if (child) child.kill()
      else finish(null, String(error))
    }
  }

  launch()

  return {
    events: (async function* () {
      for (;;) {
        if (!queue.length) await new Promise<void>((done) => (wake = done))

        const event = queue.shift()

        if (event === undefined) return
        yield event
      }
    })(),
    say(text) {
      if (ending) return
      waiting.push(text)
      sendNext()
    },
    stop() {
      if (!running || interrupted || ending) return
      interrupted = true
      child?.kill("SIGINT")
    },
    async end() {
      const current = child

      if (!current) {
        if (!ending) finish(null, "")

        return
      }
      if (!ending) {
        ending = true
        current.kill()
      }
      await current.exited
    },
  }
}

export const antigravity: Adapter<AntigravityOptions> = {
  name: "antigravity",
  title: "Antigravity",
  skill: SKILL,
  defaults: {},
  installed: (project) => installedSkill(project, SKILL),
  provision: (project): SetUp => installSkill(project, SKILL),
  withdraw: (project, keep?: Keep): SetUp => uninstallSkill(project, SKILL, keep),
  run: () => antigravityCli(),
}
