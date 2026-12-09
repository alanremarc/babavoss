// The surface's page, shown in its tab: what the surface says, live, and the same actions the agent is offered.
// `icon` is the surface's mark on the rail, its tabs and home: change it to one for what the surface is. It is drawn
// with the kit and the theme's tokens, so it follows the person's theme, mode, text size and motion unasked; a page that
// moves by script or has a sidebar reads `useConventions()` for the rest.
import { useState } from "react"
import { HandIcon } from "lucide-react"
import type { Handle } from "babavoss/core/index.ts"
import { Alert, AlertDescription, Button, WorkbenchAddress, WorkbenchPage, WorkbenchSpacer, WorkbenchToolbar } from "babavoss/kit/index.ts"
import { useLive, useTab } from "babavoss/shell/ui/index.tsx"

export const icon = <HandIcon aria-hidden />

type Root = { greeting: string; proposed?: string; accept?: Handle; decline?: Handle }

export default function Greeting() {
  const { view, error } = useLive<Root>("/")
  const { address, call } = useTab()
  const [refused, setRefused] = useState("")
  const decide = async (handle: Handle) => {
    const answer = await call("/", handle.name, handle.args)

    setRefused(answer.outcome === "refused" ? answer.reason : "")
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <WorkbenchToolbar label="Greeting">
        <span className="min-w-0 truncate px-1 text-body font-semibold">Greeting</span>
        <WorkbenchSpacer />
        <WorkbenchAddress uri={address} />
      </WorkbenchToolbar>
      <WorkbenchPage>
        <h1 className="text-large font-semibold">{view?.greeting}</h1>
        {view?.proposed !== undefined ? (
          <section className="flex flex-col gap-3 border-t pt-4" aria-label="Proposed greeting">
            <p className="text-meta text-muted-foreground">Proposed</p>
            <p className="text-body">{view.proposed}</p>
            <div className="flex gap-2">
              {view.accept && (
                <Button size="sm" onClick={() => void decide(view.accept!)}>
                  Accept
                </Button>
              )}
              {view.decline && (
                <Button variant="outline" size="sm" onClick={() => void decide(view.decline!)}>
                  Decline
                </Button>
              )}
            </div>
          </section>
        ) : (
          <p className="text-meta text-muted-foreground">A greeting proposed shows here, to accept or decline, here or in the conversation.</p>
        )}
        {(refused || error) && (
          <Alert variant="destructive">
            <AlertDescription>{refused || error}</AlertDescription>
          </Alert>
        )}
      </WorkbenchPage>
    </div>
  )
}
