// Canonical protocol error codes and error shapes

export const ERROR_CODES = {
  E_CAPABILITY_DENIED: "E_CAPABILITY_DENIED",
  // The person declined a held host call.
  E_DECLINED: "E_DECLINED",
  // The person turned this host call off.
  E_OFF: "E_OFF",
  // The operation waits on the person's answer to a held host call.
  E_WAITING: "E_WAITING",
  // Blueprint state changed since the version a write names.
  E_STALE: "E_STALE",
  // A blueprint state file is not valid JSON.
  E_BROKEN_STATE: "E_BROKEN_STATE",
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

export interface HostErrorShape {
  readonly code: ErrorCode
  readonly message: string
  readonly details?: Readonly<Record<string, unknown>>
}
