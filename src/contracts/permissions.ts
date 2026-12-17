// Capability permission grants, store schema, and policy evaluation result contracts

import type { ErrorCode } from "./errors.ts"
import type { CapabilityDeclarations, CapabilityName } from "./manifest.ts"

export interface PermissionGrant {
  readonly bundleSha256: string
  readonly grantedAt: string
  readonly mode?: "packed" | "dev"
  readonly workspaceRoot?: string
  readonly capabilities: CapabilityDeclarations
}

export interface PermissionStoreData {
  readonly schemaVersion: 1
  readonly grants: Readonly<Record<string, PermissionGrant>>
}

export interface CapabilityEvalRequest {
  readonly skill: string
  readonly capability: CapabilityName
  readonly bundleSha256: string
  readonly bundleMode: "packed" | "dev"
  readonly workspaceRoot: string
  readonly declared: CapabilityDeclarations | undefined
  readonly targetPath?: string
  readonly canonicalTargetPath?: string
  readonly command?: string
  readonly cwd?: string
  readonly canonicalCwd?: string
  readonly netUrl?: string
}

export interface CapabilityAllow {
  readonly allowed: true
}

export interface CapabilityDeny {
  readonly allowed: false
  readonly code: ErrorCode
  readonly reason: string
}

export type CapabilityDecision = CapabilityAllow | CapabilityDeny
