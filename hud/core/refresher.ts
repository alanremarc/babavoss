// Refresher: runs one load at a time, and once more when it was asked again meanwhile, so answers never land out of order

export interface Refresher {
  /** Resolves when no load is running or wanted. Never rejects: `load` handles its own failures. */
  readonly refresh: () => Promise<void>
}

export function createRefresher(load: () => Promise<void>): Refresher {
  let running: Promise<void> | null = null
  let wantsAnother = false

  const run = async (): Promise<void> => {
    do {
      wantsAnother = false
      try {
        await load()
      } catch {
        // The next refresh starts over.
      }
    } while (wantsAnother)
    running = null
  }

  return {
    refresh: () => {
      if (running) {
        wantsAnother = true
      } else {
        running = run()
      }

      return running
    },
  }
}
