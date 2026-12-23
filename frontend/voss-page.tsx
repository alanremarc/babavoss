// The page at "/": the palette alone, over every home, with every call that waits

import type { StudioBootstrap } from "../sdk/contracts/index.ts"
import { HeldCalls } from "./hud/held-calls.tsx"
import { Corner, PaletteStage } from "./hud/hud.tsx"
import { Palette } from "./hud/palette.tsx"
import { isPaletteCovered } from "./parts/dom.ts"
import { Toasts } from "./parts/toasts.tsx"
import { useAppearance } from "./tab/appearance.ts"
import { usePaletteKey } from "./tab/use-palette-key.ts"
import { useToasts } from "./tab/use-toasts.ts"
import { useVossConnection } from "./voss/connection.ts"
import { useHeldCalls } from "./voss/use-held-calls.ts"
import { useVoss } from "./voss/use-voss.ts"

export function VossPage({ bootstrap }: { readonly bootstrap: StudioBootstrap }) {
  const { calls, read: readCalls, hear: hearCalls } = useHeldCalls(bootstrap.initial.calls)
  const { toasts, notify } = useToasts()
  useAppearance(bootstrap.settings)

  const { api, lostConnection } = useVossConnection(bootstrap, {
    onOpen: () => {
      void voss.refresh()
      readCalls(api)
    },
    onEvent: (event) => {
      if (!hearCalls(event)) {
        voss.hear(event)
      }
    },
  })
  const voss = useVoss(bootstrap, api, true)

  usePaletteKey(null, () => {
    if (!isPaletteCovered()) {
      document.querySelector<HTMLInputElement>('[data-slot="palette-field"]')?.focus()
    }
  })

  return (
    <main data-slot="voss-page" className="relative h-dvh min-h-64 overflow-hidden bg-well text-body text-foreground">
      <PaletteStage>
        <Palette bootstrap={bootstrap} api={api} holdings={voss} own={null} alone lostConnection={lostConnection} onProblem={notify} onClose={() => {}} />
      </PaletteStage>
      <Corner>
        <HeldCalls calls={calls} api={api} notify={notify} />
      </Corner>
      <Toasts toasts={toasts} />
    </main>
  )
}
