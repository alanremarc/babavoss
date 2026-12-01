// Settings navigation and the active page of the tab.
import { Suspense } from "react"
import { DatabaseIcon, InfoIcon, KeyboardIcon, PaletteIcon, PlugIcon, SettingsIcon, SlidersHorizontalIcon } from "lucide-react"
import { WorkbenchSidebar, workbenchSidebarRow } from "../../../kit/layouts/parts.tsx"
import { useLive, useTab } from "../../ui/tab.tsx"
import { SETTINGS_PAGES } from "../src/pages.ts"
import { Appearance } from "./appearance.tsx"
import { Storage } from "./archive.tsx"
import { General } from "./general.tsx"
import { Harnesses } from "./harnesses.tsx"
import { Line, Section } from "./parts.tsx"
import { KeyboardShortcuts } from "./shortcuts.tsx"

export const icon = <SettingsIcon aria-hidden />

const pages = {
  "/general": { panel: General, icon: SlidersHorizontalIcon },
  "/harnesses": { panel: Harnesses, icon: PlugIcon },
  "/appearance": { panel: Appearance, icon: PaletteIcon },
  "/shortcuts": { panel: KeyboardShortcuts, icon: KeyboardIcon },
  "/archive": { panel: Storage, icon: DatabaseIcon },
  "/about": { panel: About, icon: InfoIcon },
}

export default function Settings() {
  const { view } = useLive<{ unsaved?: string }>("/")
  const { address, route, navigate } = useTab()
  const page = SETTINGS_PAGES.find(({ at }) => at === route) ?? SETTINGS_PAGES[0]
  const Panel = pages[page.at].panel

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row-reverse side-left:md:flex-row">
      <WorkbenchSidebar label="Settings pages" title="Settings" className="border-b md:w-48 md:border-b-0 side-left:md:border-r side-right:md:border-l">
        <ul className="flex overflow-x-auto md:flex-col">
          {SETTINGS_PAGES.map(({ at, title }) => {
            const Icon = pages[at].icon

            return (
              <li key={at} className="shrink-0 whitespace-nowrap">
                <a
                  href={address + at}
                  aria-current={page.at === at ? "page" : undefined}
                  className={workbenchSidebarRow}
                  onClick={(event) => {
                    if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
                    event.preventDefault()
                    navigate(at)
                  }}
                >
                  <Icon aria-hidden className="size-glyph" />
                  {title}
                </a>
              </li>
            )
          })}
        </ul>
      </WorkbenchSidebar>
      <div key={page.at} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-5 text-body sm:px-7 sm:py-8 [&_[data-slot=toggle-group-item][data-state=on]]:bg-accent [&_[data-slot=toggle-group-item][data-state=on]]:text-accent-foreground">
          <h1 className="text-large font-semibold">{page.title}</h1>
          {view?.unsaved && <p role="alert" className="text-destructive">{view.unsaved}</p>}
          <Suspense fallback={<p role="status" className="text-meta text-muted-foreground">Loading…</p>}>
            <Panel />
          </Suspense>
        </div>
      </div>
    </div>
  )
}

function About() {
  const { view } = useLive<{ version: string; website: string; source: string }>("/about")

  if (!view) return null

  return (
    <Section title="Baba Voss">
      <Line label="Running version"><span className="font-mono">{view.version}</span></Line>
      <div className="flex gap-4 pt-2">
        <a href={view.website} className="underline underline-offset-4" target="_blank" rel="noreferrer">Website</a>
        <a href={view.source} className="underline underline-offset-4" target="_blank" rel="noreferrer">Source code</a>
      </div>
    </Section>
  )
}
