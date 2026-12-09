// Settings navigation and the active page of the tab.
import { Suspense } from "react"
import { DatabaseIcon, InfoIcon, KeyboardIcon, PaletteIcon, PanelLeftIcon, PanelRightIcon, SettingsIcon } from "lucide-react"
import { Alert, AlertDescription } from "../../../kit/components/alert.tsx"
import { Button } from "../../../kit/components/button.tsx"
import { WorkbenchAddress, WorkbenchSidebar, WorkbenchSpacer, WorkbenchSplit, WorkbenchToolbar, useSidebar, workbenchSidebarRow } from "../../../kit/layouts/parts.tsx"
import { useConventions, useLive, useTab } from "../../ui/tab.tsx"
import { SETTINGS_PAGES } from "../src/pages.ts"
import { Appearance } from "./appearance.tsx"
import { Storage } from "./archive.tsx"
import { Line, Section } from "./parts.tsx"
import { KeyboardShortcuts } from "./shortcuts.tsx"

export const icon = <SettingsIcon aria-hidden />

const pages = {
  "/appearance": { panel: Appearance, icon: PaletteIcon },
  "/shortcuts": { panel: KeyboardShortcuts, icon: KeyboardIcon },
  "/archive": { panel: Storage, icon: DatabaseIcon },
  "/about": { panel: About, icon: InfoIcon },
}

export default function Settings() {
  const { view } = useLive<{ unsaved?: string }>("/")
  const { address, route, navigate } = useTab()
  const { side } = useConventions()
  const sidebar = useSidebar(640)
  const page = SETTINGS_PAGES.find(({ at }) => at === route) ?? SETTINGS_PAGES[0]
  const Panel = pages[page.at].panel
  const ToggleIcon = side === "right" ? PanelRightIcon : PanelLeftIcon

  const nav = (
    <WorkbenchSidebar label="Settings pages" title="Settings" className="h-full">
      <ul className="flex flex-col py-1">
        {SETTINGS_PAGES.map(({ at, title }) => {
          const Icon = pages[at].icon

          return (
            <li key={at}>
              <a
                href={address + at}
                aria-current={page.at === at ? "page" : undefined}
                className={workbenchSidebarRow}
                onClick={(event) => {
                  if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
                  event.preventDefault()
                  navigate(at)
                  sidebar.close()
                }}
              >
                <Icon aria-hidden className="size-glyph shrink-0" />
                <span className="min-w-0 truncate">{title}</span>
              </a>
            </li>
          )
        })}
      </ul>
    </WorkbenchSidebar>
  )

  return (
    <WorkbenchSplit
      containerRef={sidebar.ref}
      narrow={sidebar.narrow}
      open={sidebar.open}
      onClose={sidebar.close}
      side={side}
      defaultSize="26%"
      minSize="18%"
      maxSize="42%"
      sidebar={nav}
    >
      <WorkbenchToolbar label="Settings">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-pressed={sidebar.open}
          aria-label={sidebar.open ? "Hide sidebar" : "Show sidebar"}
          onClick={sidebar.toggle}
        >
          <ToggleIcon />
        </Button>
        <h1 className="min-w-0 truncate px-1 text-body font-semibold">{page.title}</h1>
        <WorkbenchSpacer />
        <WorkbenchAddress uri={`${address}${page.at}`} />
      </WorkbenchToolbar>
      <div key={page.at} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-5 text-body sm:px-7 sm:py-6 [&_[data-slot=toggle-group-item][data-state=on]]:bg-accent [&_[data-slot=toggle-group-item][data-state=on]]:text-accent-foreground">
          {view?.unsaved && (
            <Alert variant="destructive">
              <AlertDescription>{view.unsaved}</AlertDescription>
            </Alert>
          )}
          <Suspense fallback={<p role="status" className="text-meta text-muted-foreground">Loading…</p>}>
            <Panel />
          </Suspense>
        </div>
      </div>
    </WorkbenchSplit>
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
