// The surface's page (`frame/sheet` = `header/bar` + `content/prose`): what the surface says, live, and the same
// actions the agent is offered. `icon` is the surface's mark on the rail, its tabs and home.
import { useState } from "react"
import { HandIcon } from "lucide-react"
import type { Handle } from "babavoss/core/index.ts"
import { Alert, AlertDescription, Button, Content, Frame, Header } from "babavoss/kit/index.ts"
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
    <Frame.Sheet
      headerLabel="Greeting"
      headerNav={<span className="min-w-0 truncate px-1 text-body font-semibold">Greeting</span>}
      headerTools={<Header.Copy uri={address} />}
    >
      <Content.Prose>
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
      </Content.Prose>
    </Frame.Sheet>
  )
}
