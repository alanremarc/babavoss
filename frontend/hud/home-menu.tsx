// The menu of a home: who it is, where its folder is, how it is addressed, and what the person can do to it

import type { ApiHomeSummary } from "../../sdk/contracts/index.ts"
import type { VossFacts } from "../core/voss-facts.ts"
import { errorText } from "../core/words.ts"
import { HomeMark, HomeName } from "../parts/home-face.tsx"
import type { VossApi } from "../voss/connection.ts"
import { removeHome } from "../voss/requests.ts"
import { MenuAction, MenuActions, MenuActionTwice, MenuAddresses, MenuHead, MenuNote } from "./menu.tsx"

export function HomeMenu({
  home,
  voss,
  api,
  go,
  inView = false,
  onProblem,
  close,
}: {
  readonly home: ApiHomeSummary
  readonly voss: VossFacts
  readonly api: VossApi
  /** Shows a place of this home: "/" is the home itself. */
  readonly go: (place: string) => void
  /** The palette stands in it now, so there is nowhere to go. */
  readonly inView?: boolean
  readonly onProblem: (text: string) => void
  readonly close: () => void
}) {
  const to = (place: string) => () => {
    close()
    go(place)
  }

  const remove = async () => {
    try {
      await removeHome(api, home.slug)
      location.assign("/")
    } catch (err) {
      onProblem(errorText(err))
    }
  }

  return (
    <div data-slot="home-menu" data-home={home.slug} className="flex flex-col">
      <MenuHead mark={<HomeMark place={home} />}>
        <span className="flex min-w-0 items-baseline gap-2 font-semibold">
          <HomeName place={home} />
        </span>
      </MenuHead>
      <MenuNote>
        <span className="truncate" title={home.path}>
          {home.exists ? (home.displayPath ?? home.path) : "This folder is missing"}
        </span>
      </MenuNote>
      <MenuAddresses address={home.address ?? `${voss.address}/${home.slug}`} />
      <MenuActions>
        {!inView && (
          <MenuAction action="open" onRun={to("/")}>
            Open
          </MenuAction>
        )}
        <MenuAction action="audit" onRun={to("/audit")}>
          Audit
        </MenuAction>
        <MenuAction action="settings" onRun={to("/settings")}>
          Settings
        </MenuAction>
        <MenuAction
          action="copy-path"
          onRun={() => {
            void navigator.clipboard?.writeText(home.path)
            close()
          }}
        >
          Copy path
        </MenuAction>
        <MenuActionTwice action="remove-home" sure="Remove from the list?" onRun={() => void remove()}>
          Remove
        </MenuActionTwice>
      </MenuActions>
    </div>
  )
}
