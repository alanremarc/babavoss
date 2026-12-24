// The menu of the voss: its name, its version, its address, and its pages

import { AUDIT, SETTINGS } from "../core/studio-routes.ts"
import type { VossFacts } from "../core/voss-facts.ts"
import { VossMark } from "../parts/voss-face.tsx"
import { MenuAction, MenuActions, MenuAddresses, MenuHead, MenuNote } from "./menu.tsx"

export function VossMenu({
  voss,
  go,
  close,
}: {
  readonly voss: VossFacts
  readonly go: (place: string) => void
  readonly close: () => void
}) {
  return (
    <div data-slot="voss-menu" className="flex flex-col">
      <MenuHead mark={<VossMark />}>
        <span className="truncate font-semibold">{voss.name}</span>
      </MenuHead>
      <MenuNote>
        <span className="truncate">babavoss {voss.version}</span>
      </MenuNote>
      <MenuAddresses address={voss.address} />
      <MenuActions>
        <MenuAction
          action="voss-audit"
          onRun={() => {
            close()
            go(AUDIT)
          }}
        >
          Audit
        </MenuAction>
        <MenuAction
          action="voss-settings"
          onRun={() => {
            close()
            go(SETTINGS)
          }}
        >
          Settings
        </MenuAction>
      </MenuActions>
    </div>
  )
}
