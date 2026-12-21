// Pure check of host calls against declared capability scopes, with path globbing and allowlists

import { ERROR_CODES } from "../contracts/index.ts"
import type {
  CapabilityDecision,
  CapabilityEvalRequest,
  ExecCapabilityScope,
  FsCapabilityScope,
  NetCapabilityScope,
} from "../contracts/index.ts"

const SHELL_META_RE = /[;&|`$<>()\n\r]/

export function normalizePosixPath(input: string): string {
  const replaced = input.replace(/\\/g, "/")
  const isAbsolute = replaced.startsWith("/")
  const segments = replaced.split("/")
  const stack: string[] = []

  for (const segment of segments) {
    if (segment === "" || segment === ".") {
      continue
    }
    if (segment === "..") {
      if (stack.length > 0 && stack[stack.length - 1] !== "..") {
        stack.pop()
      } else if (!isAbsolute) {
        stack.push("..")
      }
      continue
    }
    stack.push(segment)
  }

  const joined = stack.join("/")

  return isAbsolute ? `/${joined}` : joined
}

function resolvePattern(pattern: string, workspaceRoot: string): string {
  const cleanRoot = normalizePosixPath(workspaceRoot).replace(/\/+$/, "")

  if (pattern === "$WORKSPACE") {
    return cleanRoot
  }
  if (pattern.startsWith("$WORKSPACE/")) {
    return normalizePosixPath(`${cleanRoot}/${pattern.slice("$WORKSPACE/".length)}`)
  }
  if (pattern.startsWith("/")) {
    return normalizePosixPath(pattern)
  }

  return normalizePosixPath(`${cleanRoot}/${pattern}`)
}

function globToRegExp(glob: string): RegExp {
  let out = "^"
  let i = 0

  while (i < glob.length) {
    const ch = glob[i] ?? ""

    if (ch === "*") {
      if (glob[i + 1] === "*") {
        if (glob[i + 2] === "/") {
          out += "(?:.*/)?"
          i += 3
        } else {
          out += ".*"
          i += 2
        }
      } else {
        out += "[^/]*"
        i += 1
      }
    } else if (ch === "?") {
      out += "[^/]"
      i += 1
    } else if ("\\.^$+{}()|[]".includes(ch)) {
      out += `\\${ch}`
      i += 1
    } else {
      out += ch
      i += 1
    }
  }

  out += "$"

  return new RegExp(out)
}

export function matchesPathPattern(candidatePath: string, pattern: string, workspaceRoot: string): boolean {
  const normalizedCandidate = normalizePosixPath(candidatePath).replace(/\/+$/, "") || "/"
  const resolvedPattern = resolvePattern(pattern, workspaceRoot).replace(/\/+$/, "") || "/"

  if (!resolvedPattern.includes("*") && !resolvedPattern.includes("?")) {
    return normalizedCandidate === resolvedPattern || normalizedCandidate.startsWith(`${resolvedPattern}/`)
  }

  if (resolvedPattern.endsWith("/**")) {
    const rootPrefix = resolvedPattern.slice(0, -3)

    if (normalizedCandidate === rootPrefix || normalizedCandidate.startsWith(`${rootPrefix}/`)) {
      return true
    }
  }

  return globToRegExp(resolvedPattern).test(normalizedCandidate)
}

function matchesAnyPath(candidatePath: string, patterns: readonly string[], workspaceRoot: string): boolean {
  return patterns.some((pattern) => matchesPathPattern(candidatePath, pattern, workspaceRoot))
}

function checkFsScope(
  req: CapabilityEvalRequest,
  declaredScope: FsCapabilityScope | undefined,
): CapabilityDecision {
  if (!declaredScope) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `capability ${req.capability} is not declared`,
    }
  }

  const rawTarget = req.targetPath
  const canonicalTarget = req.canonicalTargetPath ?? rawTarget

  if (!canonicalTarget) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `capability ${req.capability} requires a target path`,
    }
  }

  const resolvedRaw = rawTarget
    ? (rawTarget.startsWith("/") ? normalizePosixPath(rawTarget) : normalizePosixPath(`${req.workspaceRoot}/${rawTarget}`))
    : canonicalTarget
  const resolvedCanonical = canonicalTarget.startsWith("/")
    ? normalizePosixPath(canonicalTarget)
    : normalizePosixPath(`${req.workspaceRoot}/${canonicalTarget}`)

  if (!matchesAnyPath(resolvedRaw, declaredScope.paths, req.workspaceRoot)) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `path "${resolvedRaw}" is outside declared ${req.capability} scope`,
    }
  }
  if (!matchesAnyPath(resolvedCanonical, declaredScope.paths, req.workspaceRoot)) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `canonical path "${resolvedCanonical}" escapes declared ${req.capability} scope`,
    }
  }

  return { allowed: true }
}

function checkExecScope(
  req: CapabilityEvalRequest,
  declaredScope: ExecCapabilityScope | undefined,
): CapabilityDecision {
  if (!declaredScope) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: "capability host.exec is not declared",
    }
  }

  const cmd = req.command?.trim() ?? ""

  if (cmd.length === 0 || SHELL_META_RE.test(cmd)) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `invalid executable command "${cmd}"`,
    }
  }

  if (!declaredScope.commands.includes(cmd)) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `command "${cmd}" is not declared in manifest host.exec allowlist`,
    }
  }

  const cwdToCheck = req.canonicalCwd ?? req.cwd

  if (cwdToCheck) {
    if (declaredScope.cwd && declaredScope.cwd.length > 0 && !matchesAnyPath(cwdToCheck, declaredScope.cwd, req.workspaceRoot)) {
      return {
        allowed: false,
        code: ERROR_CODES.E_CAPABILITY_DENIED,
        reason: `cwd "${cwdToCheck}" is outside declared host.exec cwd scope`,
      }
    }
  }

  return { allowed: true }
}

function matchesHostPattern(hostname: string, hostWithPort: string, pattern: string): boolean {
  const norm = pattern.trim().toLowerCase()

  if (norm === hostname || norm === hostWithPort) {
    return true
  }
  if (norm.startsWith("*.")) {
    const suffix = norm.slice(1)

    return hostname.endsWith(suffix) && hostname.length > suffix.length
  }

  return false
}

function checkNetScope(
  req: CapabilityEvalRequest,
  declaredScope: NetCapabilityScope | undefined,
): CapabilityDecision {
  if (!declaredScope) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: "capability host.net is not declared",
    }
  }

  if (!req.netUrl) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: "capability host.net requires a URL",
    }
  }

  let parsed: URL

  try {
    parsed = new URL(req.netUrl)
  } catch {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `invalid URL "${req.netUrl}"`,
    }
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `disallowed URL protocol "${parsed.protocol}"`,
    }
  }

  const hostname = parsed.hostname.toLowerCase()
  const hostWithPort = parsed.host.toLowerCase()

  if (!declaredScope.hosts.some((pattern) => matchesHostPattern(hostname, hostWithPort, pattern))) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `host "${hostWithPort}" is not in declared host.net allowlist`,
    }
  }

  return { allowed: true }
}

export function evaluateCapability(req: CapabilityEvalRequest): CapabilityDecision {
  if (!req.declared || !(req.capability in req.declared)) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `skill "${req.skill}" did not declare ${req.capability} in surface.json`,
    }
  }

  if (req.capability === "host.exec") {
    return checkExecScope(req, req.declared["host.exec"])
  }

  if (req.capability === "host.net") {
    return checkNetScope(req, req.declared["host.net"])
  }

  return checkFsScope(req, req.declared[req.capability])
}
