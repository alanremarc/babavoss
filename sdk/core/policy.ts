// Pure check of host calls: file paths against their declared scope, and well-formed commands and URLs

import { ERROR_CODES } from "../contracts/index.ts"
import type {
  CapabilityDecision,
  CapabilityEvalRequest,
  FsCapabilityScope,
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

function resolvePattern(written: string, homeRoot: string): string {
  // Manifests written before homes call the same folder $WORKSPACE.
  const pattern = written.replace(/^\$WORKSPACE(?=\/|$)/, "$$BABA_HOME")
  const cleanRoot = normalizePosixPath(homeRoot).replace(/\/+$/, "")

  if (pattern === "$BABA_HOME") {
    return cleanRoot
  }
  if (pattern.startsWith("$BABA_HOME/")) {
    return normalizePosixPath(`${cleanRoot}/${pattern.slice("$BABA_HOME/".length)}`)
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

export function matchesPathPattern(candidatePath: string, pattern: string, homeRoot: string): boolean {
  const normalizedCandidate = normalizePosixPath(candidatePath).replace(/\/+$/, "") || "/"
  const resolvedPattern = resolvePattern(pattern, homeRoot).replace(/\/+$/, "") || "/"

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

function matchesAnyPath(candidatePath: string, patterns: readonly string[], homeRoot: string): boolean {
  return patterns.some((pattern) => matchesPathPattern(candidatePath, pattern, homeRoot))
}

function checkFsScope(
  req: CapabilityEvalRequest,
  declaredScope: FsCapabilityScope | undefined,
): CapabilityDecision {
  if (!declaredScope) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `skill "${req.skill}" did not declare ${req.capability} in blueprint.json`,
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
    ? (rawTarget.startsWith("/") ? normalizePosixPath(rawTarget) : normalizePosixPath(`${req.homeRoot}/${rawTarget}`))
    : canonicalTarget
  const resolvedCanonical = canonicalTarget.startsWith("/")
    ? normalizePosixPath(canonicalTarget)
    : normalizePosixPath(`${req.homeRoot}/${canonicalTarget}`)

  if (!matchesAnyPath(resolvedRaw, declaredScope.paths, req.homeRoot)) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `path "${resolvedRaw}" is outside declared ${req.capability} scope`,
    }
  }
  if (!matchesAnyPath(resolvedCanonical, declaredScope.paths, req.homeRoot)) {
    return {
      allowed: false,
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      reason: `canonical path "${resolvedCanonical}" escapes declared ${req.capability} scope`,
    }
  }

  return { allowed: true }
}

function invalid(reason: string): CapabilityDecision {
  return { allowed: false, code: ERROR_CODES.E_INVALID_REQUEST, reason }
}

function checkExec(command = ""): CapabilityDecision {
  const cmd = command.trim()

  return cmd.length === 0 || SHELL_META_RE.test(cmd)
    ? invalid(`invalid executable command "${cmd}": name one executable and pass the rest as args`)
    : { allowed: true }
}

function checkNet(rawUrl = ""): CapabilityDecision {
  const protocol = URL.canParse(rawUrl) ? new URL(rawUrl).protocol : ""

  return protocol === "http:" || protocol === "https:"
    ? { allowed: true }
    : invalid(`invalid URL "${rawUrl}": host.net takes an absolute http or https URL`)
}

// Checks that a host call is well formed and that a file path stays inside its blueprint.json scope.
export function evaluateCapability(req: CapabilityEvalRequest): CapabilityDecision {
  if (req.capability === "host.exec") {
    return checkExec(req.command)
  }
  if (req.capability === "host.net") {
    return checkNet(req.netUrl)
  }
  if (req.capability === "host.blueprint.read" || req.capability === "host.blueprint.write" || req.capability === "host.blueprint.watch") {
    return { allowed: true }
  }

  return checkFsScope(req, req.declared?.[req.capability])
}
