// A tab's panel, under the rail: stacked GPU-warm layers (`visibility: hidden` + `inert` when inactive) so switching
// between open surfaces is sub-1ms instant with zero layout reflow, plus a subtle 2px edge loading hairline (no
// full-screen loading spinners) and error/empty panels.
import { type ReactNode } from "react"
import { CircleAlertIcon, RotateCwIcon } from "lucide-react"
import { cn } from "../../kit/cn.ts"
import { Alert, AlertDescription, AlertTitle } from "../../kit/components/alert"
import { Button } from "../../kit/components/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../../kit/components/empty"
import { contentId, tabId } from "./rail.tsx"

/**
 * Stacked absolute-fill tab panel. Inactive panels stay mounted with `visibility: hidden` + `inert` rather than
 * `display: none`, preserving iframe compositor layers, scroll positions, and layout boxes for instant switching.
 */
export function TabContent({ address, hidden, children }: { address: string; hidden: boolean; children: ReactNode }) {
  return (
    <section
      role="tabpanel"
      id={contentId(address)}
      aria-labelledby={tabId(address)}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
      className={cn(
        "absolute inset-0 flex min-h-0 flex-col bg-background",
        hidden ? "pointer-events-none invisible z-0" : "visible z-10",
      )}
    >
      {children}
    </section>
  )
}

/** Razor-thin 2px indeterminate hairline along the rail edge while a surface starts or hydrates — never a loading screen. */
export function LoadingLine({ active, edge }: { active: boolean; edge: "top" | "bottom" }) {
  return (
    <div
      aria-hidden={!active}
      data-slot="shell-loading-line"
      className={cn(
        "pointer-events-none absolute inset-x-0 z-40 h-0.5 overflow-hidden transition-opacity duration-150",
        edge === "bottom" ? "bottom-0" : "top-0",
        active ? "opacity-100" : "opacity-0",
      )}
    >
      <span
        className="block h-full w-1/2 rounded-full bg-primary/70 motion-reduce:w-full motion-reduce:animate-none"
        style={active ? { animation: "baba-load-slide 1.1s cubic-bezier(.4,0,.2,1) infinite" } : undefined}
      />
    </div>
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
