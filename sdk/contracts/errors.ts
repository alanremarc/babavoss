// Canonical protocol error codes and error shapes for Surface OS

export const ERROR_CODES = {
  E_CAPABILITY_DENIED: "E_CAPABILITY_DENIED",
  E_STALE_GEN: "E_STALE_GEN",
  E_REFUSED: "E_REFUSED",
  E_NOT_FOUND: "E_NOT_FOUND",
  E_INVALID_REQUEST: "E_INVALID_REQUEST",
  E_LEASE_LOST: "E_LEASE_LOST",
  E_UNAUTHORIZED: "E_UNAUTHORIZED",
  E_RUNTIME_FAILED: "E_RUNTIME_FAILED",
  E_MANIFEST_INVALID: "E_MANIFEST_INVALID",
  E_HASH_MISMATCH: "E_HASH_MISMATCH",
  E_INTERNAL: "E_INTERNAL",
} as const

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES]

export interface SurfaceErrorShape {
  readonly code: ErrorCode
  readonly message: string
  readonly details?: Readonly<Record<string, unknown>>
}
