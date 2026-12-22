// Host calls waiting for the person, with Approve and Decline: on the pages that list babas, and over any other view

import { useState } from "react"
import { Button, cn } from "babavoss/ui"
import type { ApiAnswerCallRequest, ApiHeldCallsResponse, HeldCall } from "../sdk/contracts/index.ts"
import { BabaAvatar } from "./baba-avatar.tsx"
import { babaName } from "./babas.ts"
import { useStudio } from "./context.tsx"
import { CALL_KIND_LABEL, describeCause } from "./host-calls.ts"

function HeldCallCard({ call, floating }: { readonly call: HeldCall; readonly floating: boolean }) {
  const { api, babas, notify } = useStudio()
  const [answering, setAnswering] = useState(false)
  const baba = babas.find((b) => b.babaId === call.babaId)

  const answer = async (approve: boolean) => {
    setAnswering(true)
    const body: ApiAnswerCallRequest = { approve }
    const res = await api<ApiHeldCallsResponse & { error?: { message: string } }>(
      `/__api/calls/${encodeURIComponent(call.id)}`,
      { method: "POST", body: JSON.stringify(body) },
    ).catch(() => ({ error: { message: "Could not reach the host" } }))

    if (res.error) {
      setAnswering(false)
      notify(res.error.message)
    }
  }

  return (
    <div
      role="alert"
      data-slot="held-call"
      className={cn(
        "flex gap-x-3 gap-y-2 rounded-lg border border-border bg-card px-3 py-2.5 text-body text-card-foreground max-sm:flex-col sm:items-center",
        floating && "shadow-md",
      )}
    >
      <div className="flex min-w-0 flex-1 gap-2.5">
        <span className="relative mt-px h-fit shrink-0">
          <BabaAvatar babaId={call.babaId} className="size-4.5" />
          <span aria-hidden className="absolute -top-0.5 -right-0.5 size-1.5 animate-pulse rounded-full bg-destructive ring-2 ring-card" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex min-w-0 items-baseline gap-2">
            <span className="truncate font-medium">{call.label ?? call.capability.replace(/^host\./, "")}</span>
            {call.kind && <span className="shrink-0 text-meta text-muted-foreground">{CALL_KIND_LABEL[call.kind]}</span>}
          </p>
          <p className="line-clamp-3 font-mono text-meta wrap-anywhere text-foreground/80" title={call.target}>
            {call.target}
          </p>
          <p className="truncate text-meta text-muted-foreground">
            {baba ? babaName(baba) : call.skill} · asked by {describeCause(call)}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 gap-1.5 max-sm:pl-7">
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

export function HeldCalls({ calls, floating = false }: { readonly calls: readonly HeldCall[]; readonly floating?: boolean }) {
  if (calls.length === 0) {
    return null
  }

  return (
    <section
      aria-label="Calls waiting for you"
      className={cn("flex w-full flex-col gap-2", floating && "max-h-[60vh] overflow-y-auto")}
    >
      {calls.map((call) => (
        <HeldCallCard key={call.id} call={call} floating={floating} />
      ))}
    </section>
  )
}
