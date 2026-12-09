// Shared preview frame for Guide recipes: centers a compact floating Toolbar.Floating pill (Wide/Narrow + optional
// Left/Right side toggle) above a framed live specimen container.
import type { ReactNode } from "react"
import { MonitorIcon, PanelLeftIcon, PanelRightIcon, SmartphoneIcon } from "lucide-react"
import { cn, Header, Toolbar } from "babavoss/kit/index.ts"

export function PreviewFrame({
  viewport,
  onViewport,
  side,
  onSide,
  extra,
  narrowWidth = "max-w-[420px]",
  children,
}: {
  viewport: "wide" | "narrow"
  onViewport: (v: "wide" | "narrow") => void
  side?: "left" | "right"
  onSide?: (s: "left" | "right") => void
  extra?: ReactNode
  narrowWidth?: string
  children: ReactNode
}) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-foreground/[0.02]">
      <div className="pointer-events-none flex shrink-0 justify-center px-4 pt-3">
        <Toolbar.Floating label="Preview controls" className="pointer-events-auto gap-1.5">
          <Header.Segments
            label="Preview width"
            options={[
              { id: "wide", label: "Wide viewport", icon: <MonitorIcon aria-hidden /> },
              { id: "narrow", label: "Narrow sidekick", icon: <SmartphoneIcon aria-hidden /> },
            ]}
            value={viewport}
            set={onViewport}
          />
          {side && onSide && (
            <>
              <Toolbar.Divider />
              <Header.Segments
                label="Preview panel side"
                options={[
                  { id: "left", label: "Sidebar on left", icon: <PanelLeftIcon aria-hidden /> },
                  { id: "right", label: "Sidebar on right", icon: <PanelRightIcon aria-hidden /> },
                ]}
                value={side}
                set={onSide}
              />
            </>
          )}
          {extra && (
            <>
              <Toolbar.Divider />
              {extra}
            </>
          )}
        </Toolbar.Floating>
      </div>
      <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-hidden p-3 sm:p-4">
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background shadow-xs transition-[max-width] duration-150 motion-reduce:transition-none",
            viewport === "narrow" ? narrowWidth : "max-w-full",
          )}
        >
          {children}
        </div>
      </div>
    </div>
  )
}
