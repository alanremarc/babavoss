// Pure default-deny capability policy evaluator with path globbing, allowlists, and SHA-256 pinning

import { ERROR_CODES } from "../contracts/index.ts"
import type {
  CapabilityDecision,
  CapabilityEvalRequest,
  ExecCapabilityScope,
  FsCapabilityScope,
  NetCapabilityScope,
  PermissionStoreData,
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
  grantedScope: FsCapabilityScope | undefined,
): CapabilityDecision {
  if (!declaredScope || !grantedScope) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `capability ${req.capability} is not declared and granted`,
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
  if (!matchesAnyPath(resolvedCanonical, grantedScope.paths, req.workspaceRoot)) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `canonical path "${resolvedCanonical}" is outside granted ${req.capability} scope`,
    }
  }

  return { allowed: true }
}

function checkExecScope(
  req: CapabilityEvalRequest,
  declaredScope: ExecCapabilityScope | undefined,
  grantedScope: ExecCapabilityScope | undefined,
): CapabilityDecision {
  if (!declaredScope || !grantedScope) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: "capability host.exec is not declared and granted",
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

  if (!grantedScope.commands.includes(cmd)) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `command "${cmd}" is not granted in permissions host.exec allowlist`,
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
    if (grantedScope.cwd && grantedScope.cwd.length > 0 && !matchesAnyPath(cwdToCheck, grantedScope.cwd, req.workspaceRoot)) {
      return {
        allowed: false,
        code: ERROR_CODES.E_CAPABILITY_DENIED,
        reason: `cwd "${cwdToCheck}" is outside granted host.exec cwd scope`,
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
  grantedScope: NetCapabilityScope | undefined,
): CapabilityDecision {
  if (!declaredScope || !grantedScope) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: "capability host.net is not declared and granted",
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

  if (!grantedScope.hosts.some((pattern) => matchesHostPattern(hostname, hostWithPort, pattern))) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `host "${hostWithPort}" is not in granted host.net allowlist`,
    }
  }

  return { allowed: true }
}

export function evaluateCapability(
  req: CapabilityEvalRequest,
  store: PermissionStoreData,
): CapabilityDecision {
  if (!req.declared || !(req.capability in req.declared)) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `skill "${req.skill}" did not declare ${req.capability} in surface.json`,
    }
  }

  if (req.revokedLocally) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `skill "${req.skill}" is locally revoked (run: baba permit ${req.skill} to re-enable)`,
    }
  }

  const mode = req.guardrails ?? "audit"
  const requiresGrant =
    mode === "strict" ||
    (mode === "exec_net" && (req.capability === "host.exec" || req.capability === "host.net"))

  if (!requiresGrant) {
    if (req.capability === "host.fs.read" || req.capability === "host.fs.write" || req.capability === "host.fs.watch") {
      const scope = req.declared[req.capability]

      return checkFsScope(req, scope, scope)
    }

    if (req.capability === "host.exec") {
      const scope = req.declared["host.exec"]

      return checkExecScope(req, scope, scope)
    }

    const scope = req.declared["host.net"]

    return checkNetScope(req, scope, scope)
  }

  const grant = store.grants[req.skill]

  if (!grant) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `skill "${req.skill}" has no approved permission grant (run: baba permit ${req.skill})`,
    }
  }

  if (grant.mode === "dev" && req.bundleMode === "packed") {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `dev grant for "${req.skill}" cannot authorize packed dist/ bundle`,
    }
  }

  if (grant.mode === "dev" && grant.workspaceRoot && normalizePosixPath(grant.workspaceRoot) !== normalizePosixPath(req.workspaceRoot)) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `dev grant for "${req.skill}" is scoped to a different workspace`,
    }
  }

  if (grant.bundleSha256 !== req.bundleSha256) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `bundleSha256 mismatch for "${req.skill}" (granted ${grant.bundleSha256.slice(0, 12)}, actual ${req.bundleSha256.slice(0, 12)}); re-approve with baba permit ${req.skill}`,
    }
  }

  if (req.capability === "host.fs.read" || req.capability === "host.fs.write" || req.capability === "host.fs.watch") {
    return checkFsScope(req, req.declared[req.capability], grant.capabilities[req.capability])
  }

  if (req.capability === "host.exec") {
    return checkExecScope(req, req.declared["host.exec"], grant.capabilities["host.exec"])
  }

  return checkNetScope(req, req.declared["host.net"], grant.capabilities["host.net"])
}
