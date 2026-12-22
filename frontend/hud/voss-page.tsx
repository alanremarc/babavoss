// The page at "/": the sheet of the voss alone, with every call that waits

import { useState } from "react"
import { type ApiHeldCallsResponse, DEFAULT_STUDIO_SETTINGS } from "../../sdk/contracts/index.ts"
import { useAppearance } from "../appearance.ts"
import type { StudioBootstrap } from "../context.tsx"
import { useHostConnection } from "../host-connection.ts"
import { HeldCalls } from "./held-calls.tsx"
import { HUD_ALONE, Sheet } from "./parts.tsx"
import { VossSheet } from "./voss-sheet.tsx"

export function VossPage({ bootstrap }: { readonly bootstrap: StudioBootstrap }) {
  const [calls, setCalls] = useState(() => bootstrap.initial?.heldCalls ?? [])
  /** Counts what the voss reported, so the sheet reads it again. */
  const [changed, setChanged] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  useAppearance(bootstrap.settings ?? DEFAULT_STUDIO_SETTINGS)

  const { api, lostConnection } = useHostConnection(bootstrap, {
    onOpen: () => {
      setChanged((n) => n + 1)
      void api<ApiHeldCallsResponse>("/__api/calls").then(
        (res) => res.calls && setCalls(res.calls),
        () => {},
      )
    },
    onEvent: ({ type, payload }) => {
      if (type === "calls_changed" && payload) {
        setCalls((payload as ApiHeldCallsResponse).calls ?? [])
      } else if (type !== "audit_event") {
        setChanged((n) => n + 1)
      }
    },
  })

  return (
    <main data-slot="voss-page" className="relative h-dvh min-h-64 overflow-hidden bg-well text-body text-foreground">
      <div data-slot="hud" data-level="voss" className={HUD_ALONE}>
        <HeldCalls calls={calls} api={api} notify={setProblem} />
        <Sheet data-slot="hud-sheet" data-level="voss">
          <VossSheet bootstrap={bootstrap} api={api} changed={changed} lostConnection={lostConnection} />
        </Sheet>
        {problem && (
          <p role="status" className="px-3 text-meta text-destructive">
            {problem}
          </p>
        )}
      </div>
    </main>
  )
}
