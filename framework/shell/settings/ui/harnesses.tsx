// Project harnesses: one row per harness to provision or remove Baba's skill file.
import { useEffect } from "react"
import type { Handle } from "../../../core/index.ts"
import { ToggleGroup, ToggleGroupItem } from "../../../kit/components/toggle-group"
import type { HarnessEntry } from "../../src/harness-connection.ts"
import { useLive, useTab } from "../../ui/tab.tsx"
import { Line, Section, useSettingAction } from "./parts.tsx"

type View = {
  refreshHarnesses?: Handle
  changeHarness?: Handle
  harnesses?: HarnessEntry[] | null
  changingHarness?: string
  harnessError?: string
}

export function Harnesses() {
  const { view } = useLive<View>("/harnesses")
  const { active, call } = useTab()
  const { run, refused } = useSettingAction("/harnesses")
  const ready = !!view?.refreshHarnesses

  useEffect(() => {
    if (active && ready) void call("/harnesses", "refreshHarnesses", {}).catch(() => {})
  }, [active, ready, call])

  if (!view) return null
  if (!view.refreshHarnesses) return <p className="text-muted-foreground">This session has no Baba project.</p>

  const { harnesses, changingHarness } = view
  const pending = harnesses === null ? "Unavailable" : "Checking…"
  const error = view.harnessError ?? refused?.reason

  return (
    <div className="flex flex-col gap-4">
      <p className="text-meta text-muted-foreground">Each enabled harness gets Baba&apos;s skill file — no hooks are installed.</p>
      {error && (
        <p role="alert" className="text-meta text-destructive">
          {error}
        </p>
      )}
      {harnesses ? (
        <Section title="Project harnesses">
          {harnesses.map((entry) => {
            const busy = changingHarness === entry.name
            const note = busy
              ? "Updating…"
              : entry.status === "missing"
                ? `${entry.files.join(" · ")} — missing, toggle On to provision`
                : entry.status === "unreadable"
                  ? "Could not read .baba/baba.config.ts"
                  : entry.files.join(" · ")
            const value = entry.status === "configured" ? "on" : entry.status === "disabled" ? "off" : ""

            return (
              <Line key={entry.name} label={entry.title} note={note}>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  spacing={0}
                  value={value}
                  aria-label={entry.title}
                  onValueChange={(next) => {
                    if (!next || !!changingHarness) return
                    void run("changeHarness", view.changeHarness, { harness: entry.name, on: next === "on" })
                  }}
                >
                  <ToggleGroupItem value="on" disabled={!!changingHarness}>
                    On
                  </ToggleGroupItem>
                  <ToggleGroupItem value="off" disabled={!!changingHarness}>
                    Off
                  </ToggleGroupItem>
                </ToggleGroup>
              </Line>
            )
          })}
        </Section>
      ) : (
        <p role="status" className="text-meta text-muted-foreground">
          {pending}
        </p>
      )}
    </div>
  )
}
