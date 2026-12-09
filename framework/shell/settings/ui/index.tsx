// Settings navigation and the active page of the tab.
import { Suspense, type MouseEvent } from "react"
import { DatabaseIcon, InfoIcon, KeyboardIcon, PaletteIcon, SettingsIcon } from "lucide-react"
import { Alert, AlertDescription } from "../../../kit/components/alert.tsx"
import { WorkbenchAddress, WorkbenchSplit, WorkbenchTree, WorkbenchTreeGroup, WorkbenchTreeItem, useSidebar } from "../../../kit/layouts/parts.tsx"
import { useConventions, useLive, useTab } from "../../ui/tab.tsx"
import { SETTINGS_PAGES } from "../src/pages.ts"
import { Appearance } from "./appearance.tsx"
import { Storage } from "./archive.tsx"
import { Line, Section } from "./parts.tsx"
import { KeyboardShortcuts } from "./shortcuts.tsx"

export const icon = <SettingsIcon aria-hidden />

const pages = {
  "/appearance": { panel: Appearance, icon: PaletteIcon, group: "preferences" },
  "/shortcuts": { panel: KeyboardShortcuts, icon: KeyboardIcon, group: "preferences" },
  "/archive": { panel: Storage, icon: DatabaseIcon, group: "preferences" },
  "/about": { panel: About, icon: InfoIcon, group: "system" },
} as const

const groups = [
  { id: "preferences", title: "Preferences" },
  { id: "system", title: "System" },
] as const

export default function Settings() {
  const { view } = useLive<{ unsaved?: string }>("/")
  const { address, route, navigate } = useTab()
  const { side } = useConventions()
  const sidebar = useSidebar("settings", 640)
  const page = SETTINGS_PAGES.find(({ at }) => at === route) ?? SETTINGS_PAGES[0]
  const Panel = pages[page.at].panel
  const activeGroup = groups.find((g) => g.id === pages[page.at].group)
  const pick = (at: (typeof SETTINGS_PAGES)[number]["at"]) => (event: MouseEvent<HTMLElement>) => {
    if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    navigate(at)
    sidebar.close()
  }

  const tree = (
    <WorkbenchTree label="Settings tree">
      {groups.map((group) => {
        const items = SETTINGS_PAGES.filter(({ at }) => pages[at].group === group.id)

        return (
          <WorkbenchTreeGroup key={group.id} label={group.title} storageKey={`settings.${group.id}`} count={items.length}>
            {items.map(({ at, title }) => {
              const Icon = pages[at].icon

              return (
                <WorkbenchTreeItem
                  key={at}
                  depth={1}
                  href={address + at}
                  active={page.at === at}
                  icon={<Icon aria-hidden className="size-glyph shrink-0" />}
                  label={title}
                  onClick={pick(at)}
                />
              )
            })}
          </WorkbenchTreeGroup>
        )
      })}
    </WorkbenchTree>
  )

  return (
    <WorkbenchSplit
      containerRef={sidebar.ref}
      narrow={sidebar.narrow}
      open={sidebar.open}
      onToggle={sidebar.toggle}
      onClose={sidebar.close}
      storageKey={sidebar.storageKey}
      side={side}
      defaultSize="26%"
      minSize="18%"
      maxSize="42%"
      sidebarLabel="Settings pages"
      sidebarTitle="Settings"
      sidebar={tree}
      headerLabel="Settings"
      headerNav={
        <>
          {activeGroup && (
            <>
              <span className="hidden text-meta text-muted-foreground sm:inline">{activeGroup.title}</span>
              <span aria-hidden className="hidden text-meta text-muted-foreground/50 sm:inline">/</span>
            </>
          )}
          <h1 className="min-w-0 truncate px-1 text-body font-semibold">{page.title}</h1>
        </>
      }
      headerTools={<WorkbenchAddress uri={`${address}${page.at}`} />}
    >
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
