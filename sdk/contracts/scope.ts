// Config layers and the check of a host call before it runs

import type { ErrorCode } from "./errors.ts"
import type { CapabilityDeclarations, CapabilityName } from "./manifest.ts"

export type ConfigLayer = "user" | "project" | "local"

export interface CapabilityEvalRequest {
  readonly skill: string
  readonly capability: CapabilityName
  readonly workspaceRoot: string
  readonly declared: CapabilityDeclarations | undefined
  readonly targetPath?: string
  readonly canonicalTargetPath?: string
  readonly command?: string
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
