// What one browser tab remembers of itself until it is closed

export function recall(key: string): string | null {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

/** Without storage, the tab only does not come back to where it was after a reload. */
export function remember(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value)
  } catch {
    // Nothing else depends on it
  }
}
