// Recent sessions: a stack of session ids, the newest first, that lets the palette toggle between two sessions

const MAX_RECENT = 50

export function pushRecent(recent: readonly string[], sessionId: string): readonly string[] {
  if (recent[0] === sessionId) return recent

  return [sessionId, ...recent.filter((id) => id !== sessionId)].slice(0, MAX_RECENT)
}

/** The newest session of the stack that is still there and is not the current one. */
export function previousSessionId(
  recent: readonly string[],
  currentId: string | undefined,
  existing: ReadonlySet<string>,
): string | undefined {
  return recent.find((id) => id !== currentId && existing.has(id))
}
