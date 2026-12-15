// A part of the page kept out of its first load: its code is fetched apart, when first drawn or ahead of that, once the
// person heads for it, and once in it draws at once, in the same frame, with no blank one between. Where the code is
// gone, the page was built before the shell's last build and is reloaded, once in a while at most.
import { use } from "react"

type Held<T> = Promise<T> & { status?: "pending" | "fulfilled" | "rejected"; value?: T; reason?: unknown }

export type Later<T> = {
  /** Fetches it ahead, once, unless it was drawn first: a fetch that fails is tried again when it is drawn. */
  load: () => void
  /** What it gives, for a component's render: suspends until it is in, and never again after. */
  use: () => T
}

const held = <T>(promise: Promise<T>): Held<T> => {
  const it: Held<T> = promise

  it.status = "pending"
  it.then(
    (value) => Object.assign(it, { status: "fulfilled", value }),
    (reason: unknown) => Object.assign(it, { status: "rejected", reason })
  )

  return it
}

/** A module loaded apart. React reads a settled promise's status, so a part fetched before it is drawn never suspends. */
export function later<T>(fetch: () => Promise<T>): Later<T> {
  let ahead: Held<T> | undefined
  let drawn: Held<T> | undefined

  return {
    load() {
      ahead ??= drawn ?? held(fetch())
    },
    use() {
      drawn ??=
        ahead && ahead.status !== "rejected"
          ? ahead
          : held(
              fetch().catch((error: unknown) => {
                if (!stale()) throw error

                return new Promise<never>(() => {})
              })
            )

      return use(drawn as Promise<T>)
    },
  }
}

const RELOADED = "babavoss.reloadedForCode"

/** Reloads a page whose code is gone, unless it did so a moment ago: a page that cannot load a part says so instead. */
function stale(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOADED) ?? 0)

    if (Date.now() - last < 10_000) return false
    sessionStorage.setItem(RELOADED, String(Date.now()))
  } catch {
    return false
  }
  location.reload()

  return true
}
