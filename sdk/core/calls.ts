// Pure host call rules: names and control resolution (the same as in the voss), and telling a refused call from a failed one

import { ERROR_CODES } from "../contracts/index.ts"
import type { CallControl, CallControls, CallKind, CallRule, ErrorCode, HostCallName, HostErrorShape, NamedCall } from "../contracts/index.ts"

/** Whether a firmware names a call: its list holds the label for that same host call. Blueprint state needs no name. */
export function isNamedCall(named: readonly NamedCall[] | undefined, call: HostCallName, label: string | undefined): boolean {
  return call.startsWith("host.blueprint.") || (named ?? []).some((one) => one.call === call && one.label === label)
}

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

const REFUSAL_CODES: readonly ErrorCode[] = [ERROR_CODES.E_DECLINED, ERROR_CODES.E_OFF, ERROR_CODES.E_NOT_DECLARED]

// The message of a host call that was not allowed to run, or null when it ran and failed, for example on a missing file.
export function hostRefusal(err: unknown): string | null {
  if (!(err instanceof Error) || !("shape" in err)) {
    return null
  }
  const shape = err.shape as HostErrorShape | undefined

  return shape && REFUSAL_CODES.includes(shape.code) ? shape.message : null
}
