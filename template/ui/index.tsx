// The surface's page (`frame/sheet` = `header/bar` + `content/prose`): what the surface says, live, and the same
// actions the agent is offered. `icon` is the surface's mark on the rail, its tabs and home.
import { HandIcon } from "lucide-react"
import type { Handle } from "babavoss/core/index.ts"
import { Button, Content, Frame, Header } from "babavoss/kit/index.ts"
import { useLive, useTab } from "babavoss/shell/ui/index.tsx"

export const icon = <HandIcon aria-hidden />

type Root = { greeting: string; proposed?: string; accept?: Handle; decline?: Handle }

export default function Greeting() {
  const { view, error } = useLive<Root>("/")
  const { address, call } = useTab()

  return (
    <Frame.Sheet headerLabel="Greeting" headerNav={<Header.Title>Greeting</Header.Title>} headerTools={<Header.Copy uri={address} />}>
      {error ? (
        <Content.Error title="Could not read greeting" message={error} />
      ) : (
        <Content.Prose>
          <h1 className="text-large font-semibold">{view?.greeting}</h1>
          {view?.proposed !== undefined ? (
            <section className="flex flex-col gap-3 border-t pt-4" aria-label="Proposed greeting">
              <p className="text-meta text-muted-foreground">Proposed</p>
              <p className="text-body">{view.proposed}</p>
              <div className="flex gap-2">
                {view.accept && (
                  <Button size="sm" onClick={() => void call("/", view.accept!.name, view.accept!.args)}>
                    Accept
                  </Button>
                )}
                {view.decline && (
                  <Button variant="outline" size="sm" onClick={() => void call("/", view.decline!.name, view.decline!.args)}>
                    Decline
                  </Button>
                )}
              </div>
            </section>
          ) : (
            <p className="text-meta text-muted-foreground">A greeting proposed shows here, to accept or decline, here or in the conversation.</p>
          )}
        </Content.Prose>
      )}
    </Frame.Sheet>
  )
}
