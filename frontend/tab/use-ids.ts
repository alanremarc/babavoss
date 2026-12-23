// A set of ids in the state of a component

import { useCallback, useState } from "react"

/** A set of ids that keeps its identity while nothing in it changes. */
export function useIds() {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set())
  const add = useCallback((id: string) => setIds((cur) => (cur.has(id) ? cur : new Set(cur).add(id))), [])
  const drop = useCallback(
    (id: string) => setIds((cur) => (cur.has(id) ? new Set([...cur].filter((other) => other !== id)) : cur)),
    [],
  )

  return [ids, add, drop] as const
}
