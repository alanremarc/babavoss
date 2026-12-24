// Entrypoint: mounts Baba Studio with what the voss put into the page

import "./styles.css"
import { Component, type ErrorInfo, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { Button, TooltipProvider } from "babavoss/ui"
import type { StudioBootstrap } from "../sdk/contracts/index.ts"
import { Studio } from "./studio.tsx"

declare global {
  interface Window {
    __STUDIO__?: StudioBootstrap
  }
}

interface BoundaryState {
  readonly error: Error | null
}

class StudioErrorBoundary extends Component<{ readonly children: ReactNode }, BoundaryState> {
  override state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error }
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error is rendered in fallback UI below
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="flex h-dvh w-full items-center justify-center bg-background p-6 text-foreground">
          <div className="flex max-w-md flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-sm">
            <h1 className="text-title font-semibold tracking-tight">Baba Studio encountered an error</h1>
            <p className="font-mono text-meta text-muted-foreground break-words">
              {this.state.error.message || "Unexpected render error"}
            </p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => location.reload()}>
                Reload studio
              </Button>
            </div>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

const root = document.getElementById("root")
const bootstrap = window.__STUDIO__

// Going back to a Studio this tab left would revive frames whose sockets are gone, so load it fresh.
window.addEventListener("pageshow", (e) => {
  if (e.persisted) {
    location.reload()
  }
})

if (root && bootstrap) {
  createRoot(root).render(
    <StudioErrorBoundary>
      <TooltipProvider>
        <Studio bootstrap={bootstrap} />
      </TooltipProvider>
    </StudioErrorBoundary>,
  )
}
