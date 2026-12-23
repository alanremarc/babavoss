// The menus of the voss, of a home and of a skill: who each is, how it is addressed, and what the person can do to it

import type { ApiHomeSummary } from "../../sdk/contracts/index.ts"
import { BlueprintAvatar } from "../baba-avatar.tsx"
import { type StudioBootstrap, useStudio } from "../context.tsx"
import type { VossApi } from "../voss-connection.ts"
import { type SkillEntry, skillPageOf } from "../skill-entry.ts"
import { skillPlace } from "../studio-routes.ts"
import { MenuAction, MenuActions, MenuActionTwice, MenuAddresses, MenuHead, MenuNote } from "./menu.tsx"
import { HomeMark, HomeName, VossMark } from "./parts.tsx"

/** The voss in the three places that name it. */
export interface VossFacts {
  readonly name: string
  /** The voss as an address writes it. */
  readonly address: string
  readonly version: string
}

export function vossFacts(bootstrap: Pick<StudioBootstrap, "vossName" | "vossAddress" | "version">): VossFacts {
  return { name: bootstrap.vossName || "voss", address: bootstrap.vossAddress || "voss", version: bootstrap.version }
}

export function VossMenu({
  voss,
  go,
  close,
}: {
  readonly voss: VossFacts
  /** Shows a page of the voss. Absent where no home is at hand to show it in. */
  readonly go?: ((place: string) => void) | undefined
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
      {go && (
        <MenuActions>
          <MenuAction
            action="voss-audit"
            onRun={() => {
              close()
              go("/audit/voss")
            }}
          >
            Audit
          </MenuAction>
          <MenuAction
            action="voss-settings"
            onRun={() => {
              close()
              go("/settings/voss")
            }}
          >
            Settings
          </MenuAction>
        </MenuActions>
      )}
    </div>
  )
}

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
  /** Its sheet is open now, so there is nowhere to go. */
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
      await api(`/__api/homes/${encodeURIComponent(home.slug)}`, { method: "DELETE" })
      location.assign("/")
    } catch (err) {
      onProblem(err instanceof Error ? err.message : String(err))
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

/** The menu of a skill of the home this tab shows. */
export function SkillMenu({ entry, close }: { readonly entry: SkillEntry; readonly close: () => void }) {
  const { navigate, openBaba } = useStudio()
  const to = (place: string) => () => {
    close()
    navigate(place)
  }

  return (
    <div data-slot="skill-menu" data-skill={entry.skill} className="flex flex-col">
      <MenuHead mark={<BlueprintAvatar src={entry.avatar} className="h-5" />}>
        <span className="truncate font-semibold">{entry.skill}</span>
      </MenuHead>
      {entry.description && (
        <p className="line-clamp-4 px-3 pb-2.5 text-meta text-muted-foreground" title={entry.description}>
          {entry.description}
        </p>
      )}
      <MenuActions>
        {entry.opensBabas && (
          <MenuAction
            action="new-baba"
            onRun={() => {
              close()
              void openBaba(entry.skill)
            }}
          >
            New baba
          </MenuAction>
        )}
        <MenuAction action="show-skill" onRun={to(skillPageOf(entry))}>
          Show skill
        </MenuAction>
        {entry.hasBlueprint && (
          <MenuAction action="skill-audit" onRun={to(skillPlace(entry.skill, "/audit"))}>
            Audit
          </MenuAction>
        )}
        {entry.hasSettings && (
          <MenuAction action="skill-settings" onRun={to(skillPlace(entry.skill, "/settings"))}>
            Settings
          </MenuAction>
        )}
      </MenuActions>
    </div>
  )
}
