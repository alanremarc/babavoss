// Host calls waiting for the person, shown above every Studio view with Approve and Decline

import { useState } from "react"
import { CircleAlertIcon } from "lucide-react"
import { Alert, AlertAction, AlertDescription, AlertTitle, Button } from "babavoss/ui"
import type { ApiAnswerCallRequest, ApiHeldCallsResponse, HeldCall } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { CALL_KIND_LABEL, describeCause } from "./host-calls.ts"

function HeldCallCard({ call }: { readonly call: HeldCall }) {
  const { api, notify } = useStudio()
  const [answering, setAnswering] = useState(false)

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
    <Alert data-slot="held-call" className="flex items-center gap-3 px-3 py-2 shadow-md has-data-[slot=alert-action]:pr-3">
      <CircleAlertIcon className="self-start text-warning" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <AlertTitle className="flex items-baseline gap-2">
          <span className="truncate">{call.label ?? call.capability}</span>
          {call.kind && <span className="text-badge font-normal text-muted-foreground">{CALL_KIND_LABEL[call.kind]}</span>}
        </AlertTitle>
        <AlertDescription className="line-clamp-3 font-mono text-meta break-all text-foreground" title={call.target}>
          {call.target}
        </AlertDescription>
        <span className="truncate text-badge text-muted-foreground">
          {describeCause(call)} · {call.skill} {call.babaId}
        </span>
      </div>
      <AlertAction className="static flex shrink-0 gap-1">
        <Button size="sm" disabled={answering} onClick={() => void answer(true)}>
          Approve
        </Button>
        <Button size="sm" variant="outline" disabled={answering} onClick={() => void answer(false)}>
          Decline
        </Button>
      </AlertAction>
    </Alert>
  )
}

export function HeldCalls({ calls }: { readonly calls: readonly HeldCall[] }) {
  if (calls.length === 0) {
    return null
  }

  return (
    <section aria-label="Calls waiting for you" className="flex max-h-[60vh] w-full flex-col gap-2 overflow-y-auto">
      {calls.map((call) => (
        <HeldCallCard key={call.id} call={call} />
      ))}
    </section>
  )
}
