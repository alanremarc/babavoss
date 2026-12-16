// Tab panel host: stacked GPU-warm layers (`visibility: hidden` + `inert` when inactive) for instant switching,
// plus a subtle 2px top edge loading hairline and crash recovery alert.
import { type ReactNode } from "react"
import { RotateCwIcon } from "lucide-react"
import { cn } from "../../../../ui/kit/cn.ts"
import { Alert, AlertDescription, AlertTitle } from "../../../../ui/kit/components/alert"
import { Button } from "../../../../ui/kit/components/button"
import { contentId, tabId } from "../rail/rail.tsx"

/** Stacked absolute-fill tab panel keeping inactive iframes warm in memory for instant tab swaps. */
export function TabContent({ address, hidden, children }: { address: string; hidden: boolean; children: ReactNode }) {
  return (
    <section
      role="tabpanel"
      id={contentId(address)}
      aria-labelledby={tabId(address)}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
      className={cn("absolute inset-0 flex min-h-0 flex-col bg-background", hidden ? "pointer-events-none invisible z-0" : "visible z-10")}
    >
      {children}
    </section>
  )
}

/** Razor-thin 2px indeterminate hairline along the top edge while a surface starts or hydrates. */
export function LoadingLine({ active }: { active: boolean }) {
  if (!active) return null

  return (
    <div
      aria-hidden={false}
      data-slot="shell-loading-line"
      className="pointer-events-none absolute inset-x-0 top-0 z-40 h-0.5 overflow-hidden"
    >
      <span className="baba-load-slide block h-full w-1/2 rounded-full bg-primary/70 motion-reduce:w-full" />
    </div>
  )
}

/** Crash or build failure panel for a broken surface tab, with optional stderr and 1-click restart. */
export const TabBroken = ({ title = "This tab is broken", why, stderr, restart }: { title?: string; why: string; stderr?: string; restart?: () => void }) => (
  <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
    <Alert variant="destructive" className="w-auto">
      <AlertTitle>{title}</AlertTitle>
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
