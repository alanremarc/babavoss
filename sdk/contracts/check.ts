// The check of a host call before it runs: what is asked, and the verdict

import type { ErrorCode } from "./errors.ts"
import type { DeclaredPaths, HostCallName } from "./manifest.ts"

export interface CallCheck {
  readonly skill: string
  readonly call: HostCallName
  readonly homeDir: string
  readonly declared: DeclaredPaths | undefined
  readonly targetPath?: string
  readonly canonicalTargetPath?: string
  readonly command?: string
  readonly netUrl?: string
}

export type CallVerdict =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly code: ErrorCode; readonly reason: string }
