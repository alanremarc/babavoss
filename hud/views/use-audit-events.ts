// The events that pass a filter, a page at a time, with new ones added as the daemon appends them

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { AuditEvent, EventFilter } from "../contracts/index.ts"
import { mergeEvents } from "../core/audit.ts"
import { createRefresher } from "../core/refresher.ts"
import { useHud } from "./context.ts"

const PAGE = 100

interface Loaded {
  readonly filter: EventFilter
  readonly events: readonly AuditEvent[]
  readonly hasMore: boolean
}

export interface AuditEvents {
  /** Null until the first answer for this filter. */
  readonly events: readonly AuditEvent[] | null
  readonly hasMore: boolean
  readonly loadMore: () => void
}

/** `filter` must stay the same object while nothing in it changes. */
export function useAuditEvents(filter: EventFilter): AuditEvents {
  const { attempt, client, data } = useHud()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const latest = useRef(filter)
  latest.current = filter

  const load = useCallback(
    async (beforeId?: number) => {
      await attempt(async () => {
        const { events } = await client.auditEvents({
          ...filter,
          limit: PAGE,
          ...(beforeId === undefined ? {} : { beforeId }),
        })
        if (latest.current !== filter) return
        setLoaded((current) => {
          const same = current?.filter === filter ? current : null
          const isAtEnd = beforeId !== undefined || !same

          return {
            filter,
            events: mergeEvents(same?.events ?? [], events),
            hasMore: isAtEnd ? events.length === PAGE : same.hasMore,
          }
        })
      })
    },
    [attempt, client, filter]
  )
  const refresher = useMemo(() => createRefresher(() => load()), [load])

  useEffect(() => {
    void refresher.refresh()
  }, [data.auditVersion, refresher])

  const current = loaded?.filter === filter ? loaded : null

  return {
    events: current?.events ?? null,
    hasMore: current?.hasMore ?? false,
    loadMore: () => void load(current?.events.at(-1)?.id),
  }
}
