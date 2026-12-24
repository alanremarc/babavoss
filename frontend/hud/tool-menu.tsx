// The menu of the firmware of a folder: what it is for, a new baba from it, and its pages

import { type ToolEntry, toolPageOf } from "../core/tool-entry.ts"
import { toolPlace } from "../core/studio-routes.ts"
import { FirmwareAvatar } from "../parts/tool-face.tsx"
import { MenuAction, MenuActions, MenuHead } from "./menu.tsx"

export function ToolMenu({
  entry,
  go,
  onNew,
  close,
}: {
  readonly entry: ToolEntry
  /** Shows a page of it, in its folder. */
  readonly go: (place: string) => void
  /** Makes a new baba from it. */
  readonly onNew: () => void
  readonly close: () => void
}) {
  const then = (run: () => void) => () => {
    close()
    run()
  }

  return (
    <div data-slot="tool-menu" data-tool={entry.tool} className="flex flex-col">
      <MenuHead mark={<FirmwareAvatar src={entry.avatar} className="h-5" />}>
        <span className="truncate font-semibold">{entry.tool}</span>
      </MenuHead>
      {entry.description && (
        <p className="line-clamp-4 px-3 pb-2.5 text-meta text-muted-foreground" title={entry.description}>
          {entry.description}
        </p>
      )}
      <MenuActions>
        {entry.opensBabas && (
          <MenuAction action="new-baba" onRun={then(onNew)}>
            New baba
          </MenuAction>
        )}
        <MenuAction action="show-tool" onRun={then(() => go(toolPageOf(entry)))}>
          Show tool
        </MenuAction>
        {entry.hasFirmware && (
          <MenuAction action="tool-audit" onRun={then(() => go(toolPlace(entry.tool, "/audit")))}>
            Audit
          </MenuAction>
        )}
        {entry.hasSettings && (
          <MenuAction action="tool-settings" onRun={then(() => go(toolPlace(entry.tool, "/settings")))}>
            Settings
          </MenuAction>
        )}
      </MenuActions>
    </div>
  )
}
