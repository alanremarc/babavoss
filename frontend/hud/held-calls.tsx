// Host calls waiting for the person, with Approve and Decline: over the HUD in every tab, whichever home the baba lives in

import { useState } from "react"
import { Button } from "babavoss/ui"
import type { ApiAnswerCallRequest, ApiBabaSummary, ApiHeldCallsResponse, HeldCall } from "../../sdk/contracts/index.ts"
import { BabaAvatar } from "../baba-avatar.tsx"
import { homeOfUrl } from "../homes.ts"
import type { HostApi } from "../host-connection.ts"
import { CALL_KIND_LABEL, describeCause } from "../host-calls.ts"
import { babaHint } from "./baba-row.tsx"

interface Around {
  readonly api: HostApi
  readonly notify: (text: string) => void
  /** The babas this tab knows. */
  readonly babas?: readonly ApiBabaSummary[]
  /** The home this tab hosts. A call from another home says which. */
  readonly ownHome?: string
  /** Shows a baba of this tab's home without leaving the page. */
  readonly onPick?: (baba: ApiBabaSummary) => void
}

function HeldCallCard({ call, api, notify, babas, ownHome, onPick }: Around & { readonly call: HeldCall }) {
  const [answering, setAnswering] = useState(false)
  const baba = babas?.find((b) => b.babaId === call.babaId)
  const from = homeOfUrl(call.studioUrl)
  const elsewhere = from && from !== ownHome ? from : null

  const answer = async (approve: boolean) => {
    setAnswering(true)
    const body: ApiAnswerCallRequest = { approve }
    const res = await api<ApiHeldCallsResponse & { error?: { message: string } }>(
      `/__api/calls/${encodeURIComponent(call.id)}`,
      { method: "POST", body: JSON.stringify(body) },
    ).catch(() => ({ error: { message: "Could not reach the voss" } }))

    if (res.error) {
      setAnswering(false)
      notify(res.error.message)
    }
  }

  return (
    <div
      role="alert"
      data-slot="held-call"
      className="flex items-center gap-3 rounded-[13px] border border-border bg-popover px-3 py-2.5 text-body text-popover-foreground shadow-popover"
    >
      <div className="flex min-w-0 flex-1 gap-2.5">
        <a
          href={new URL(call.studioUrl, location.href).pathname}
          data-baba-id={call.babaId}
          aria-label="Show the baba that asks"
          title={baba ? babaHint(baba) : call.skill}
          onClick={(e) => {
            if (baba && onPick && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) {
              e.preventDefault()
              onPick(baba)
            }
          }}
          className="relative mt-px h-fit shrink-0 rounded-full outline-none hover:ring-[1.5px] hover:ring-foreground hover:ring-offset-2 hover:ring-offset-popover focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BabaAvatar baba={baba ?? call} className="h-5" />
          <span aria-hidden className="absolute -top-0.5 -right-0.5 size-1.5 animate-pulse rounded-full bg-destructive ring-2 ring-popover" />
        </a>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex min-w-0 items-baseline gap-2">
            <span className="truncate font-medium">{call.label ?? call.capability.replace(/^host\./, "")}</span>
            {call.kind && <span className="shrink-0 text-meta text-muted-foreground">{CALL_KIND_LABEL[call.kind]}</span>}
          </p>
          <p className="line-clamp-3 font-mono text-meta wrap-anywhere text-foreground/80" title={call.target}>
            {call.target}
          </p>
          <p className="truncate text-meta text-muted-foreground">
            {elsewhere && (
              <>
                In{" "}
                <a href={`/${encodeURIComponent(elsewhere)}`} className="text-foreground/80 underline-offset-2 hover:underline">
                  {elsewhere}
                </a>
                {" · "}
              </>
            )}
            {elsewhere ? "asked" : "Asked"} by {describeCause(call)}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-col gap-1.5">
        <Button size="sm" disabled={answering} onClick={() => void answer(true)}>
          Approve
        </Button>
        <Button size="sm" variant="outline" disabled={answering} onClick={() => void answer(false)}>
          Decline
        </Button>
      </div>
    </div>
  )
}

export function HeldCalls({ calls, ...around }: Around & { readonly calls: readonly HeldCall[] }) {
  if (calls.length === 0) {
    return null
  }

  return (
    <section aria-label="Calls waiting for you" className="flex max-h-[45%] shrink-0 flex-col gap-2 overflow-y-auto">
      {calls.map((call) => (
        <HeldCallCard key={call.id} call={call} {...around} />
      ))}
    </section>
  )
}
