// A tab's panel, under the rail: the tab's content, or what stands in its place where its surface is broken, its page
// threw while it was drawn, or it has no page.
import { type ReactNode } from "react"
import { CircleAlertIcon, LoaderCircleIcon, RotateCwIcon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "../../kit/components/alert"
import { Button } from "../../kit/components/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../../kit/components/empty"
import { contentId, tabId } from "./rail.tsx"

export function TabContent({ address, hidden, children }: { address: string; hidden: boolean; children: ReactNode }) {
  return (
    <section className="flex min-h-0 flex-1 flex-col" hidden={hidden} role="tabpanel" id={contentId(address)} aria-labelledby={tabId(address)}>
      {children}
    </section>
  )
}

/** A tab whose surface fails on what it keeps or whose process crashed: why, optional stderr, and 1-click Restart. */
export const TabBroken = ({ why, stderr, restart }: { why: string; stderr?: string; restart?: () => void }) => (
  <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
    <Alert variant="destructive" className="w-auto">
      <AlertTitle>This tab is broken</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{why}</p>
        {stderr && (
          <pre className="max-h-48 overflow-auto rounded-md border border-destructive/25 bg-background/80 p-2 font-mono text-meta whitespace-pre-wrap text-foreground">
            {stderr}
          </pre>
        )}
        {restart && (
          <div className="pt-1">
            <Button size="sm" variant="outline" onClick={restart}>
              <RotateCwIcon className="size-3.5" aria-hidden />
              Restart surface
            </Button>
          </div>
        )}
      </AlertDescription>
    </Alert>
  </div>
)

/** Quiet centered state shown while a supervised surface process starts and completes its handshake. */
export const TabStarting = ({ surface }: { surface: string }) => (
  <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-meta text-muted-foreground" aria-busy="true">
    <LoaderCircleIcon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
    <span>Starting {surface}…</span>
  </div>
)

/** A tab whose page threw while it was drawn: what it threw, and drawing it again. */
export const TabFailed = ({ error, retry }: { error: string; retry: () => void }) => (
  <Alert variant="destructive" className="m-3 w-auto">
    <AlertTitle>The surface's page failed</AlertTitle>
    <AlertDescription>{error}</AlertDescription>
    <Button variant="outline" onClick={retry}>
      Try again
    </Button>
  </Alert>
)

/** A tab of a surface that has no page, and where to give it one. */
export const TabNoPage = ({ surface }: { surface: string }) => (
  <Empty>
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <CircleAlertIcon />
      </EmptyMedia>
      <EmptyTitle>{surface} has no page</EmptyTitle>
      <EmptyDescription>Give it one: the default export of its ui/index.tsx.</EmptyDescription>
    </EmptyHeader>
  </Empty>
)
