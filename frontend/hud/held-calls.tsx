// Host calls waiting for the person, with Approve and Decline: over the HUD in every tab, whichever folder the baba points at

import { useState } from "react"
import { Button } from "babavoss/ui"
import type { ApiBabaSummary, HeldCall } from "../../sdk/contracts/index.ts"
import { babaHint } from "../core/babas.ts"
import { folderAt, folderLabel } from "../core/folders.ts"
import { CALL_KIND_LABEL, describeCause } from "../core/host-calls.ts"
import { isModified } from "../core/keys.ts"
import { pathOfUrl, placeIn } from "../core/studio-routes.ts"
import { BabaAvatar } from "../parts/baba-face.tsx"
import { useStudio } from "../tab/context.ts"
import { answerCall } from "../voss/requests.ts"

type OnPick = (baba: ApiBabaSummary) => void

function HeldCallCard({ call, onPick }: { readonly call: HeldCall; readonly onPick: OnPick }) {
  const { api, babas, folders, here, navigate, notify } = useStudio()
  const [answering, setAnswering] = useState(false)
  const baba = babas.find((b) => b.babaId === call.babaId)
  /** The folder is named when it is not the one this tab is about. */
  const elsewhere = call.homeDir && call.homeDir !== here ? folderAt(folders, call.homeDir) : null

  const answer = async (approve: boolean) => {
    setAnswering(true)
    const res = await answerCall(api, call.id, approve).catch(() => ({ error: { message: "Could not reach the voss" } }))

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
          href={pathOfUrl(call.studioUrl)}
          data-baba-id={call.babaId}
          aria-label="Show the baba that asks"
          title={baba ? babaHint(baba) : call.skill}
          onClick={(e) => {
            if (baba && !isModified(e)) {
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
            <span className="truncate font-medium">{call.label ?? call.call.replace(/^host\./, "")}</span>
            {call.kind && <span className="shrink-0 text-meta text-muted-foreground">{CALL_KIND_LABEL[call.kind]}</span>}
          </p>
          <p className="line-clamp-3 font-mono text-meta wrap-anywhere text-foreground/80" title={call.target}>
            {call.target}
          </p>
          <p className="truncate text-meta text-muted-foreground">
            {elsewhere && (
              <>
                In{" "}
                <a
                  href={placeIn("/", elsewhere.path)}
                  title={elsewhere.displayPath}
                  onClick={(e) => {
                    if (!isModified(e)) {
                      e.preventDefault()
                      navigate(placeIn("/", elsewhere.path))
                    }
                  }}
                  className="text-foreground/80 underline-offset-2 hover:underline"
                >
                  {folderLabel(elsewhere)}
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

export function HeldCalls({ onPick }: { /** Shows the baba in this tab. */ readonly onPick: OnPick }) {
  const { heldCalls } = useStudio()
  if (heldCalls.length === 0) {
    return null
  }

  return (
    <section aria-label="Calls waiting for you" className="flex max-h-[45%] shrink-0 flex-col gap-2 overflow-y-auto">
      {heldCalls.map((call) => (
        <HeldCallCard key={call.id} call={call} onPick={onPick} />
      ))}
    </section>
  )
}
