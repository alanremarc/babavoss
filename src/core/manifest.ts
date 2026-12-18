// Pure surface.json manifest validation and *.localhost Host header parser (<skill>.<pageId>.localhost)

import { CAPABILITY_NAMES } from "../contracts/index.ts"
import type {
  CapabilityDeclarations,
  CapabilityName,
  ExecCapabilityScope,
  FsCapabilityScope,
  NetCapabilityScope,
  SurfaceManifest,
} from "../contracts/index.ts"

export type ManifestValidationResult =
  | { readonly ok: true; readonly manifest: SurfaceManifest }
  | { readonly ok: false; readonly errors: readonly string[] }

export type ParsedHostRoute =
  | { readonly kind: "studio" }
  | { readonly kind: "page"; readonly skill: string; readonly pageId: string }
  | { readonly kind: "invalid"; readonly host: string }

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/
const CAPABILITY_SET: ReadonlySet<string> = new Set(CAPABILITY_NAMES)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item.length > 0)
}

function validateCapabilities(raw: unknown, errors: string[]): CapabilityDeclarations | undefined {
  if (raw === undefined) {
    return undefined
  }
  if (!isRecord(raw)) {
    errors.push("capabilities must be an object")

    return undefined
  }

  const out: {
    "host.fs.read"?: FsCapabilityScope
    "host.fs.write"?: FsCapabilityScope
    "host.fs.watch"?: FsCapabilityScope
    "host.exec"?: ExecCapabilityScope
    "host.net"?: NetCapabilityScope
  } = {}

  for (const [key, scope] of Object.entries(raw)) {
    if (!CAPABILITY_SET.has(key)) {
      errors.push(`unknown capability: ${key}`)
      continue
    }
    const cap = key as CapabilityName
    if (!isRecord(scope)) {
      errors.push(`capability ${cap} scope must be an object`)
      continue
    }

    if (cap === "host.fs.read" || cap === "host.fs.write" || cap === "host.fs.watch") {
      if (!isStringArray(scope.paths) || scope.paths.length === 0) {
        errors.push(`capability ${cap} requires a non-empty paths array`)
        continue
      }
      out[cap] = { paths: [...scope.paths] }
    } else if (cap === "host.exec") {
      if (!isStringArray(scope.commands) || scope.commands.length === 0) {
        errors.push("capability host.exec requires a non-empty commands array")
        continue
      }
      if (scope.cwd !== undefined && !isStringArray(scope.cwd)) {
        errors.push("capability host.exec cwd must be an array of non-empty strings")
        continue
      }
      out["host.exec"] = scope.cwd
        ? { commands: [...scope.commands], cwd: [...scope.cwd] }
        : { commands: [...scope.commands] }
    } else if (cap === "host.net") {
      if (!isStringArray(scope.hosts) || scope.hosts.length === 0) {
        errors.push("capability host.net requires a non-empty hosts array")
        continue
      }
      out["host.net"] = { hosts: [...scope.hosts] }
    }
  }

  return out
}

export function validateManifest(raw: unknown): ManifestValidationResult {
  const errors: string[] = []

  if (!isRecord(raw)) {
    return { ok: false, errors: ["manifest must be a JSON object"] }
  }

  if (raw.schemaVersion !== 1) {
    errors.push("schemaVersion must be 1")
  }
  if (typeof raw.name !== "string" || !SLUG_RE.test(raw.name)) {
    errors.push("name must be a lowercase slug matching /^[a-z0-9][a-z0-9-]{0,62}$/")
  }
  if (typeof raw.version !== "string" || raw.version.trim().length === 0) {
    errors.push("version must be a non-empty string")
  }
  if (typeof raw.description !== "string" || raw.description.trim().length === 0) {
    errors.push("description must be a non-empty string")
  }
  if (typeof raw.entry !== "string" || raw.entry.trim().length === 0) {
    errors.push("entry must be a non-empty string")
  }
  if (raw.ui !== undefined && (typeof raw.ui !== "string" || raw.ui.trim().length === 0)) {
    errors.push("ui must be a non-empty string when provided")
  }
  if (raw.icon !== undefined && (typeof raw.icon !== "string" || raw.icon.trim().length === 0)) {
    errors.push("icon must be a non-empty string when provided")
  }
  if (typeof raw.dist !== "string" || raw.dist.trim().length === 0) {
    errors.push("dist must be a non-empty string")
  }
  if (raw.coopCoep !== undefined && typeof raw.coopCoep !== "boolean") {
    errors.push("coopCoep must be a boolean when provided")
  }

  const capabilities = validateCapabilities(raw.capabilities, errors)

  if (errors.length > 0) {
    return { ok: false, errors }
  }

  const manifest: SurfaceManifest = {
    schemaVersion: 1,
    name: raw.name as string,
    version: raw.version as string,
    description: raw.description as string,
    ...(raw.icon !== undefined ? { icon: (raw.icon as string).trim() } : {}),
    entry: raw.entry as string,
    ...(raw.ui !== undefined ? { ui: raw.ui as string } : {}),
    dist: raw.dist as string,
    ...(raw.coopCoep !== undefined ? { coopCoep: raw.coopCoep as boolean } : {}),
    ...(capabilities !== undefined ? { capabilities } : {}),
  }

  return { ok: true, manifest }
}

export function isValidSlug(value: string): boolean {
  return SLUG_RE.test(value)
}

export function parseHostHeader(hostHeader: string | null | undefined): ParsedHostRoute {
  if (!hostHeader) {
    return { kind: "studio" }
  }

  const withoutPort = hostHeader.trim().toLowerCase().replace(/:\d+$/, "")

  if (withoutPort === "localhost" || withoutPort === "127.0.0.1" || withoutPort === "[::1]") {
    return { kind: "studio" }
  }

  if (withoutPort.endsWith(".localhost")) {
    const prefix = withoutPort.slice(0, -".localhost".length)
    const parts = prefix.split(".")

    if (parts.length === 2) {
      const skill = parts[0] ?? ""
      const pageId = parts[1] ?? ""

      if (SLUG_RE.test(skill) && SLUG_RE.test(pageId)) {
        return { kind: "page", skill, pageId }
      }
    }
  }

  return { kind: "invalid", host: withoutPort }
}
