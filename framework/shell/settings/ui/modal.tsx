// Shell-owned Settings modal: opened from the always-visible settings icon on the right edge of the tab rail.
// Reads and persists `~/.baba/settings.json` directly via `/_/settings.json` without being a surface tab.
import { useEffect, useState } from "react"
import { DatabaseIcon, InfoIcon, KeyboardIcon, PaletteIcon } from "lucide-react"
import { cn } from "../../../kit/cn.ts"
import { Alert, AlertDescription } from "../../../kit/components/alert.tsx"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../../kit/components/dialog.tsx"
import { announce } from "../../ui/appearance.ts"
import { SETTINGS_PAGES } from "../src/pages.ts"
import { settingsOf, type Settings } from "../src/settings.ts"
import { Appearance } from "./appearance.tsx"
import { Storage } from "./archive.tsx"
import { Line, Section } from "./parts.tsx"
import { KeyboardShortcuts } from "./shortcuts.tsx"

type PageId = (typeof SETTINGS_PAGES)[number]["at"]

const ICONS = {
  "/appearance": PaletteIcon,
  "/shortcuts": KeyboardIcon,
  "/archive": DatabaseIcon,
  "/about": InfoIcon,
} as const

type MetaInfo = { version: string; website: string; source: string }

export function SettingsModal({
  open,
  onOpenChange,
  settings,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: Settings
}) {
  const [page, setPage] = useState<PageId>("/appearance")
  const [unsaved, setUnsaved] = useState<string>()
  const [meta, setMeta] = useState<MetaInfo>()

  useEffect(() => {
    if (!open) return
    void fetch("/_/settings.json", { headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : undefined))
      .then((data: (Partial<MetaInfo> & Record<string, unknown>) | undefined) => {
        if (!data) return
        announce(settingsOf(data))
        if (typeof data.version === "string" && typeof data.website === "string" && typeof data.source === "string") {
          setMeta({ version: data.version, website: data.website, source: data.source })
        }
      })
      .catch(() => {})
  }, [open])

  const save = async (patch: Partial<Settings>) => {
    setUnsaved(undefined)
    announce(patch)
    try {
      const res = await fetch("/_/settings.json", {
        method: "PATCH",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify(patch),
      })
      const data = (await res.json()) as Record<string, unknown>

      if (!res.ok) setUnsaved(typeof data.error === "string" ? data.error : `HTTP ${res.status}`)
      else announce(settingsOf(data))
    } catch (e) {
      setUnsaved(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="settings-modal"
        className="flex h-[min(82vh,560px)] w-[min(94vw,680px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-[680px]"
      >
        <DialogHeader className="shrink-0 border-b px-4 py-3">
          <DialogTitle>Settings</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            aria-label="Settings sections"
            className="flex shrink-0 gap-1 overflow-x-auto border-b bg-sidebar/60 p-2 sm:w-44 sm:flex-col sm:border-r sm:border-b-0"
          >
            {SETTINGS_PAGES.map(({ at, title }) => {
              const Icon = ICONS[at]
              const active = page === at

              return (
                <button
                  key={at}
                  type="button"
                  onClick={() => setPage(at)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-7 shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 text-meta transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5",
                    active ? "bg-foreground/10 font-medium text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                  )}
                >
                  <Icon aria-hidden className="shrink-0" />
                  <span className="truncate">{title}</span>
                </button>
              )
            })}
          </nav>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5 py-4 text-body">
            <div className="flex flex-col gap-5 [&_[data-slot=toggle-group-item][data-state=on]]:bg-accent [&_[data-slot=toggle-group-item][data-state=on]]:text-accent-foreground">
              {unsaved && (
                <Alert variant="destructive">
                  <AlertDescription>{unsaved}</AlertDescription>
                </Alert>
              )}
              {page === "/appearance" && <Appearance settings={settings} save={save} />}
              {page === "/shortcuts" && <KeyboardShortcuts settings={settings} save={save} />}
              {page === "/archive" && <Storage settings={settings} save={save} />}
              {page === "/about" && <About meta={meta} />}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function About({ meta }: { meta?: MetaInfo }) {
  return (
    <Section title="Baba Voss">
      <Line label="Running version">
        <span className="font-mono">{meta?.version ?? "—"}</span>
      </Line>
      {meta && (
        <div className="flex gap-4 pt-2">
          <a href={meta.website} className="underline underline-offset-4" target="_blank" rel="noreferrer">
            Website
          </a>
          <a href={meta.source} className="underline underline-offset-4" target="_blank" rel="noreferrer">
            Source code
          </a>
        </div>
      )}
    </Section>
  )
}
