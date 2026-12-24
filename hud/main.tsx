// Entry point: mounts the HUD with what the daemon put on the page

import { Component } from "react"
import type { ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { readBootstrap } from "./adapters/bootstrap.ts"
import { Button } from "./ui/button.tsx"
import { TooltipProvider } from "./ui/tooltip.tsx"
import { App } from "./views/app.tsx"

interface BoundaryState {
  readonly error: Error | null
}

class ErrorBoundary extends Component<{ readonly children: ReactNode }, BoundaryState> {
  override state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error }
  }

  override render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <main className="flex h-full flex-col items-center justify-center gap-3 p-6">
        <h1 className="text-base font-medium">The HUD failed</h1>
        <p className="max-w-md font-mono text-xs break-words text-muted-foreground">{error.message}</p>
        <Button onClick={() => location.reload()}>Reload</Button>
      </main>
    )
  }
}

const root = document.getElementById("root")

if (root) {
  createRoot(root).render(
    <ErrorBoundary>
      <TooltipProvider>
        <App bootstrap={readBootstrap()} />
      </TooltipProvider>
    </ErrorBoundary>,
  )
}
