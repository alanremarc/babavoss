// Pure CLI argument parser, key=value payload parser, and -e batch expression parser for surf

import type { ApiBatchStep } from "../contracts/index.ts"

export interface CommonCliFlags {
  readonly session: string
  readonly json: boolean
  readonly full: boolean
  readonly gen?: number
  readonly home?: string
  readonly port?: number
  readonly projectDir?: string
}

export type ParsedCliCommand =
  | { readonly kind: "help"; readonly flags: CommonCliFlags }
  | { readonly kind: "daemon"; readonly subcommand: "start" | "stop" | "status"; readonly foreground: boolean; readonly flags: CommonCliFlags }
  | { readonly kind: "ls"; readonly flags: CommonCliFlags }
  | { readonly kind: "open"; readonly skill: string; readonly flags: CommonCliFlags }
  | { readonly kind: "pack"; readonly skill: string; readonly flags: CommonCliFlags }
  | { readonly kind: "permit"; readonly skill: string; readonly flags: CommonCliFlags }
  | { readonly kind: "diagnose"; readonly targetSession: string; readonly flags: CommonCliFlags }
  | { readonly kind: "batch"; readonly steps: readonly ApiBatchStep[]; readonly flags: CommonCliFlags }
  | { readonly kind: "view"; readonly skill: string; readonly route: string; readonly flags: CommonCliFlags }
  | { readonly kind: "act"; readonly skill: string; readonly handle: string; readonly route?: string; readonly payload?: unknown; readonly flags: CommonCliFlags }

export function tokenizeExpression(expr: string): string[] {
  const tokens: string[] = []
  let current = ""
  let quote: "'" | '"' | null = null
  let escaped = false

  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i]!

    if (escaped) {
      current += ch
      escaped = false
      continue
    }
    if (ch === "\\" && quote !== "'") {
      escaped = true
      continue
    }
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current)
        current = ""
      }
      continue
    }
    current += ch
  }

  if (current.length > 0) {
    tokens.push(current)
  }

  return tokens
}

function parseScalarValue(raw: string): unknown {
  if (raw === "true") {
    return true
  }
  if (raw === "false") {
    return false
  }
  if (raw === "null") {
    return null
  }
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) {
    return Number(raw)
  }
  if ((raw.startsWith("{") && raw.endsWith("}")) || (raw.startsWith("[") && raw.endsWith("]"))) {
    try {
      return JSON.parse(raw)
    } catch {
      return raw
    }
  }

  return raw
}

export function parsePayloadTokens(tokens: readonly string[]): unknown {
  if (tokens.length === 0) {
    return undefined
  }

  if (tokens.length === 1) {
    const single = tokens[0]!

    if (single.startsWith("{") || single.startsWith("[")) {
      try {
        return JSON.parse(single)
      } catch {
        throw new Error(`Invalid JSON payload: ${single}`)
      }
    }
  }

  const obj: Record<string, unknown> = {}
  let matchedKv = false

  for (const token of tokens) {
    const eq = token.indexOf("=")

    if (eq > 0) {
      matchedKv = true
      const key = token.slice(0, eq)
      const val = token.slice(eq + 1)
      obj[key] = parseScalarValue(val)
    } else if (tokens.length === 1) {
      return parseScalarValue(token)
    } else {
      throw new Error(`Expected key=value pair or JSON payload, got "${token}"`)
    }
  }

  return matchedKv ? obj : undefined
}

export function parseSkillInvocation(tokens: readonly string[], full = false): ApiBatchStep {
  const skill = tokens[0]

  if (!skill) {
    throw new Error("Missing skill name in expression")
  }

  if (tokens.length === 1) {
    return { kind: "view", skill, route: "/", ...(full ? { full: true } : {}) }
  }

  const second = tokens[1]!

  if (second === "act") {
    const handle = tokens[2]

    if (!handle) {
      throw new Error(`Missing handle after "${skill} act"`)
    }
    const payload = parsePayloadTokens(tokens.slice(3))

    return {
      kind: "act",
      skill,
      handle,
      ...(payload !== undefined ? { payload } : {}),
    }
  }

  if (second.startsWith("/")) {
    if (tokens.length === 2) {
      return { kind: "view", skill, route: second, ...(full ? { full: true } : {}) }
    }
    const third = tokens[2]!

    if (third === "act") {
      const handle = tokens[3]

      if (!handle) {
        throw new Error(`Missing handle after "${skill} ${second} act"`)
      }
      const payload = parsePayloadTokens(tokens.slice(4))

      return {
        kind: "act",
        skill,
        handle,
        route: second,
        ...(payload !== undefined ? { payload } : {}),
      }
    }

    const payload = parsePayloadTokens(tokens.slice(3))

    return {
      kind: "act",
      skill,
      handle: third,
      route: second,
      ...(payload !== undefined ? { payload } : {}),
    }
  }

  const payload = parsePayloadTokens(tokens.slice(2))

  return {
    kind: "act",
    skill,
    handle: second,
    ...(payload !== undefined ? { payload } : {}),
  }
}

export function parseCliArgs(argv: readonly string[]): ParsedCliCommand {
  let session = process.env.SURFACE_SESSION ?? "main"
  let json = false
  let full = false
  let foreground = false
  let gen: number | undefined
  let home: string | undefined
  let port: number | undefined
  let projectDir: string | undefined
  const batchExpressions: string[] = []
  const positional: string[] = []

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!

    if (arg === "--help" || arg === "-h") {
      return {
        kind: "help",
        flags: { session, json, full },
      }
    }
    if (arg === "--json") {
      json = true
      continue
    }
    if (arg === "--full") {
      full = true
      continue
    }
    if (arg === "--foreground") {
      foreground = true
      continue
    }
    if (arg === "--session" && argv[i + 1]) {
      session = argv[i + 1]!
      i += 1
      continue
    }
    if (arg === "--gen" && argv[i + 1]) {
      const parsed = Number(argv[i + 1])

      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new Error(`Invalid --gen value: ${argv[i + 1]}`)
      }
      gen = parsed
      i += 1
      continue
    }
    if (arg === "--home" && argv[i + 1]) {
      home = argv[i + 1]
      i += 1
      continue
    }
    if (arg === "--port" && argv[i + 1]) {
      const parsed = Number(argv[i + 1])

      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
        throw new Error(`Invalid --port value: ${argv[i + 1]}`)
      }
      port = parsed
      i += 1
      continue
    }
    if (arg === "--project" && argv[i + 1]) {
      projectDir = argv[i + 1]
      i += 1
      continue
    }
    if (arg === "-e" && argv[i + 1]) {
      batchExpressions.push(argv[i + 1]!)
      i += 1
      continue
    }
    positional.push(arg)
  }

  const flags: CommonCliFlags = {
    session,
    json,
    full,
    ...(gen !== undefined ? { gen } : {}),
    ...(home !== undefined ? { home } : {}),
    ...(port !== undefined ? { port } : {}),
    ...(projectDir !== undefined ? { projectDir } : {}),
  }

  if (batchExpressions.length > 0) {
    const steps = batchExpressions.map((expr) => {
      const tokens = tokenizeExpression(expr)
      let stepFull = full
      const filtered: string[] = []

      for (const token of tokens) {
        if (token === "--full") {
          stepFull = true
        } else {
          filtered.push(token)
        }
      }

      return parseSkillInvocation(filtered, stepFull)
    })

    return { kind: "batch", steps, flags }
  }

  if (positional.length === 0) {
    return { kind: "help", flags }
  }

  const head = positional[0]!

  if (head === "ls" || head === "/") {
    return { kind: "ls", flags }
  }

  if (head === "daemon") {
    const sub = positional[1]

    if (sub === "start" || sub === "stop" || sub === "status") {
      return { kind: "daemon", subcommand: sub, foreground, flags }
    }
    throw new Error(`Unknown daemon subcommand: ${sub ?? "(missing)"}. Expected start | stop | status`)
  }

  if (head === "open") {
    const skill = positional[1]

    if (!skill) {
      throw new Error("Usage: surf open <skill>")
    }

    return { kind: "open", skill, flags }
  }

  if (head === "pack") {
    const skill = positional[1]

    if (!skill) {
      throw new Error("Usage: surf pack <skill>")
    }

    return { kind: "pack", skill, flags }
  }

  if (head === "permit") {
    const skill = positional[1]

    if (!skill) {
      throw new Error("Usage: surf permit <skill>")
    }

    return { kind: "permit", skill, flags }
  }

  if (head === "diagnose") {
    return { kind: "diagnose", targetSession: positional[1] ?? session, flags }
  }

  const step = parseSkillInvocation(positional, full)

  if (step.kind === "view") {
    return { kind: "view", skill: step.skill, route: step.route, flags }
  }

  return {
    kind: "act",
    skill: step.skill,
    handle: step.handle,
    ...(step.route ? { route: step.route } : {}),
    ...(step.payload !== undefined ? { payload: step.payload } : {}),
    flags,
  }
}
