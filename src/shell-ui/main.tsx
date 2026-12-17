// Entrypoint mounting the React + Tailwind v4 BabaShell viewer inside TooltipProvider

import "./styles.css"
import { createRoot } from "react-dom/client"
import { TooltipProvider } from "babavoss/ui"
import type { ShellBootstrap } from "./context.tsx"
import { Shell } from "./shell.tsx"

declare global {
  interface Window {
    __BABASHELL__?: ShellBootstrap
  }
}

const root = document.getElementById("root")
const bootstrap = window.__BABASHELL__

if (root && bootstrap) {
  createRoot(root).render(
    <TooltipProvider>
      <Shell bootstrap={bootstrap} />
    </TooltipProvider>,
  )
}
