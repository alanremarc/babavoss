// What the path in the palette's field leads to, asked of the voss as the person types

import { useEffect, useState } from "react"
import type { ApiPlaceResponse } from "../../sdk/contracts/index.ts"
import { errorText } from "../core/words.ts"
import type { VossApi } from "./connection.ts"
import { readPlace } from "./requests.ts"

interface Answer {
  readonly path: string
  readonly folder: string | null
  readonly place?: ApiPlaceResponse
  /** Why the path leads nowhere. */
  readonly problem?: string
}

/** `folder` is the one a new baba would point at. While the next path is read, nothing is known and `waiting` is true. */
export function usePlaceAt(api: VossApi, path: string | null, folder: string | null) {
  const [answer, setAnswer] = useState<Answer | null>(null)

  useEffect(() => {
    if (path === null) {
      return
    }
    let gone = false
    const timer = setTimeout(() => {
      readPlace(api, path, folder).then(
        (place) => !gone && setAnswer({ path, folder, place }),
        (err: unknown) => !gone && setAnswer({ path, folder, problem: errorText(err) }),
      )
    }, 60)

    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [api, path, folder])

  const known = path !== null && answer?.path === path && answer.folder === folder ? answer : null

  return { place: known?.place ?? null, problem: known?.problem ?? null, waiting: path !== null && known === null }
}
