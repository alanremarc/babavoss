// The page at "/": the sheet of the voss alone, with every call that waits

import { useState } from "react"
import type { StudioBootstrap } from "../sdk/contracts/index.ts"
import { HeldCalls } from "./hud/held-calls.tsx"
import { HUD_ALONE, Sheet } from "./hud/sheet.tsx"
import { VossSheet } from "./hud/voss-sheet.tsx"
import { useAppearance } from "./tab/appearance.ts"
import { useVossConnection } from "./voss/connection.ts"
import { useHeldCalls } from "./voss/use-held-calls.ts"

export function VossPage({ bootstrap }: { readonly bootstrap: StudioBootstrap }) {
  const { calls, read: readCalls, hear: hearCalls } = useHeldCalls(bootstrap.initial.calls)
  /** Counts what the voss reported, so the sheet reads it again. */
  const [changed, setChanged] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  useAppearance(bootstrap.settings)

  const { api, lostConnection } = useVossConnection(bootstrap, {
    onOpen: () => {
      setChanged((n) => n + 1)
      readCalls(api)
    },
    onEvent: (event) => {
      if (!hearCalls(event) && event.type !== "audit_event") {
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
