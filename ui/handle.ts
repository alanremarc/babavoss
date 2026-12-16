// A headless control: a handle the view offers, bound by its name, and what a page needs to draw its own control for it.
// It draws nothing: the page gives the look. Present only while the view at its path offers the handle, so a page never
// shows a control the person cannot use, and never decides again what the view already decided.
import { useCallback, useState } from "react"
import { handles, type Args, type Json, type Schema } from "../core/baba/view.ts"
import type { Answer } from "./client.ts"
import { useLive, useTab, type CallOptions } from "./tab.tsx"

export type Control = {
  name: string
  description: string
  /** The fixed args the view bound: a call carries them. */
  args: Args
  /** The inputs a call gives, as the handle declares them: a form reads its fields from here. */
  open: Schema
  /** A call of this control is out. */
  pending: boolean
  /** Why the last call was refused; cleared by the next call. */
  refused?: string
  /** Calls the handle with its fixed args and `input`; a refusal is toasted by the shell unless `quiet`. */
  call: (input?: Args, options?: CallOptions) => Promise<Answer>
}

const same = (a: Json | undefined, b: Json | undefined) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The handle `name` the view at `path` (the tab's `/` by default) offers, whose fixed args include `args` where several
 * share the name (a row's); undefined while none is offered.
 */
export function useHandle(name: string, { path = "/", args = {} }: { path?: string; args?: Args } = {}): Control | undefined {
  const { call } = useTab()
  const { view } = useLive<Json>(path)
  const [pending, setPending] = useState(false)
  const [refused, setRefused] = useState<string>()
  const offered = handles(view).find((h) => h.name === name && Object.entries(args).every(([k, v]) => same(h.args[k], v)))
  const fixed = JSON.stringify(offered?.args ?? {})
  const act = useCallback(
    async (input: Args = {}, options?: CallOptions) => {
      setPending(true)
      setRefused(undefined)
      try {
        const answer = await call(path, name, { ...(JSON.parse(fixed) as Args), ...input }, options)

        if (answer.outcome === "refused") setRefused(answer.reason)

        return answer
      } finally {
        setPending(false)
      }
    },
    [call, path, name, fixed]
  )

  if (!offered) return undefined

  return { name, description: offered.description, args: offered.args, open: offered.open, pending, refused, call: act }
}
