// What a failed call to Voss means for the person who sees it.
const words: Record<string, string> = {
  tool_unavailable: "Voss doesn’t offer this here. Its tools may need a new grant.",
  access_denied: "This baba may not read that",
  invalid_input: "Voss didn’t accept the request",
  input_too_large: "This is too large to send at once",
  source_unavailable: "Couldn’t read this. Try again.",
  invalid_result: "The answer had an unexpected form",
  revision_conflict: "Somebody else saved first",
  snapshot_too_large: "This is too large to show",
  tool_changed: "Voss was updated. Reload this page.",
  execution_failed: "This failed. Try again.",
}

/** Voss answers with a stable code and the ID of the call. Everything else is already meant for a person. */
export function failure(raw: string) {
  const code = /^([a-z]+(?:_[a-z]+)+) \([A-Z0-9]+\)$/.exec(raw)?.[1]
  return new Error((code && words[code]) ?? raw, { cause: raw })
}

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
