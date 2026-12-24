// The menu of a folder: its name and branch, where it is, and what the person can do with it

import type { ApiFolder } from "../../sdk/contracts/index.ts"
import { AUDIT, placeIn } from "../core/studio-routes.ts"
import { FolderMark, FolderName } from "../parts/folder-face.tsx"
import { MenuAction, MenuActions, MenuHead, MenuNote } from "./menu.tsx"

export function FolderMenu({
  folder,
  go,
  inView = false,
  close,
}: {
  readonly folder: ApiFolder
  readonly go: (place: string) => void
  /** The palette stands in it now, so there is nowhere to go. */
  readonly inView?: boolean
  readonly close: () => void
}) {
  const to = (place: string) => () => {
    close()
    go(placeIn(place, folder.path))
  }

  return (
    <div data-slot="folder-menu" data-folder={folder.path} className="flex flex-col">
      <MenuHead mark={<FolderMark folder={folder} />}>
        <span className="flex min-w-0 items-baseline gap-2 font-semibold">
          <FolderName folder={folder} />
        </span>
      </MenuHead>
      <MenuNote>
        <span className="truncate" title={folder.path}>
          {folder.displayPath}
        </span>
        {folder.missing && <span className="shrink-0 text-warning">Folder missing</span>}
      </MenuNote>
      <MenuActions>
        {!inView && (
          <MenuAction action="open" onRun={to("/")}>
            Open
          </MenuAction>
        )}
        <MenuAction action="audit" onRun={to(AUDIT)}>
          Audit
        </MenuAction>
        <MenuAction
          action="copy-path"
          onRun={() => {
            void navigator.clipboard?.writeText(folder.path)
            close()
          }}
        >
          Copy path
        </MenuAction>
      </MenuActions>
    </div>
  )
}
