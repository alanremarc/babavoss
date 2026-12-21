// Pure host call rules: control resolution (mirrored from the Go host) and telling a refused call from a failed one

import { ERROR_CODES } from "../contracts/index.ts"
import type { CallControl, CallControls, CallKind, CallRule, ErrorCode, SurfaceErrorShape } from "../contracts/index.ts"

// The label's rule wins, then the kind's rule, then the default: only an agent's send asks.
export function resolveCallControl(
  controls: CallControls | undefined,
  call: { readonly label?: string; readonly kind?: CallKind },
  cause: keyof CallRule,
): CallControl {
  const byLabel = call.label ? controls?.labels?.[call.label]?.[cause] : undefined
  const byKind = call.kind ? controls?.kinds?.[call.kind]?.[cause] : undefined

  return byLabel ?? byKind ?? (cause === "agent" && call.kind === "send" ? "ask" : "auto")
}

const REFUSAL_CODES: readonly ErrorCode[] = [ERROR_CODES.E_DECLINED, ERROR_CODES.E_OFF, ERROR_CODES.E_CAPABILITY_DENIED]

// The message of a host call that was not allowed to run, or null when it ran and failed, for example on a missing file.
export function hostRefusal(err: unknown): string | null {
  if (!(err instanceof Error) || !("shape" in err)) {
    return null
  }
  const shape = err.shape as SurfaceErrorShape | undefined

  return shape && REFUSAL_CODES.includes(shape.code) ? shape.message : null
}
