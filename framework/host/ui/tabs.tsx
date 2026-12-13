// Tab panel host: stacked GPU-warm layers (`visibility: hidden` + `inert` when inactive) for instant switching,
// plus a subtle 2px top edge loading hairline and crash recovery alert.
import { type ReactNode } from "react"
import { RotateCwIcon } from "lucide-react"
import { cn } from "../../kit/cn.ts"
import { Alert, AlertDescription, AlertTitle } from "../../kit/components/alert"
import { Button } from "../../kit/components/button"
import { contentId, tabId } from "./rail.tsx"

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
  return (
    <div
      aria-hidden={!active}
      data-slot="shell-loading-line"
      className={cn("pointer-events-none absolute inset-x-0 top-0 z-40 h-0.5 overflow-hidden transition-opacity duration-150", active ? "opacity-100" : "opacity-0")}
    >
      <span
        className="block h-full w-1/2 rounded-full bg-primary/70 motion-reduce:w-full motion-reduce:animate-none"
        style={active ? { animation: "baba-load-slide 1.1s cubic-bezier(.4,0,.2,1) infinite" } : undefined}
      />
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
