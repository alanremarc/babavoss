// Live full-text search of the daemon, asked once the typing pauses

import { useEffect, useState } from "react"
import type { HudApiClient } from "../adapters/http.ts"
import type { SessionSummary } from "../contracts/index.ts"

const PAUSE_MS = 120

export interface SessionSearch {
  readonly matches: readonly SessionSummary[]
  readonly isSearching: boolean
}

export function useSessionSearch(client: HudApiClient, text: string): SessionSearch {
  const query = text.trim()
  const [answer, setAnswer] = useState<{ readonly query: string; readonly matches: readonly SessionSummary[] }>({
    query: "",
    matches: [],
  })

  useEffect(() => {
    if (!query) return
    const abort = new AbortController()
    const timer = setTimeout(async () => {
      const matches = await client.searchSessions(query, abort.signal).then(
        (response) => response.sessions,
        // Without an answer, the rows matched by name are still there.
        () => []
      )
      if (!abort.signal.aborted) setAnswer({ query, matches })
    }, PAUSE_MS)

    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [client, query])

  const isAnswered = !query || answer.query === query

  return { matches: query && isAnswered ? answer.matches : [], isSearching: !isAnswered }
}
