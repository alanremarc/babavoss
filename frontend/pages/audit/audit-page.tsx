// The Audit page: the record of what happened in a home, or with one skill, and what the person allows its calls to do

import { useCallback, useEffect, useMemo, useState } from "react"
import { RefreshCwIcon } from "lucide-react"
import { Button, Segmented } from "babavoss/ui"
import type { ApiAuditResponse, ConfigLayer } from "../../../sdk/contracts/index.ts"
import { type AuditWindow, DEFAULT_THRESHOLDS, withinWindow } from "../../core/audit-record.ts"
import { skillPlace } from "../../core/studio-routes.ts"
import { useStudio } from "../../tab/context.ts"
import { readAudit, saveAuditSettings } from "../../voss/requests.ts"
import { PageBar } from "../studio-page.tsx"
import { AuditEvents } from "./events.tsx"
import { Findings } from "./findings.tsx"
import { HostCallsTable } from "./host-calls-table.tsx"
import { Journal } from "./journal.tsx"
import { type AuditConfigPatch, AuditSettings } from "./recording.tsx"

export function AuditPage({
  skill,
  voss,
}: {
  readonly skill: string | undefined
  /** Every home at once, with the settings every home starts from. */
  readonly voss: boolean
}) {
  const { api, home, layeredSettings, navigate, notify, updateSettings } = useStudio()
  const [window, setWindow] = useState<AuditWindow>("all")
  const [editLayer, setEditLayer] = useState<"home" | "local">("local")
  const [data, setData] = useState<ApiAuditResponse | null>(null)
  const [saving, setSaving] = useState(false)

  const layer: ConfigLayer = voss ? "person" : editLayer

  const load = useCallback(async () => {
    const res = await readAudit(api, voss ? null : home.slug, skill).catch(() => null)
    if (res?.report) {
      setData(res)
    }
  }, [api, home.slug, voss, skill])

  useEffect(() => {
    void load()
  }, [load])

  const patchRecording = async (patch: AuditConfigPatch) => {
    setSaving(true)
    try {
      await saveAuditSettings(api, { ...patch, layer, home: home.slug })
      await load()
    } catch {
      notify("Could not save this setting")
    } finally {
      setSaving(false)
    }
  }

  const layerControls = layeredSettings?.layers[layer]?.calls
  const cfg = data?.settings
  const recording = cfg?.effective.enabled ?? true
  const events = useMemo(() => withinWindow(data?.events ?? [], window), [data, window])
  const journal = useMemo(() => withinWindow(data?.journal ?? [], window), [data, window])
  const findings = data?.report.findings ?? []

  return (
    <div data-slot="audit-page" className="stable-gutter min-h-0 flex-1 overflow-y-auto">
      <PageBar
        tools={
          <>
            <Segmented
              label="Time"
              size="xs"
              value={window}
              options={[
                { value: "all", label: "All" },
                { value: "24h", label: "24 h" },
                { value: "1h", label: "1 h" },
              ]}
              onChange={setWindow}
            />
            {!skill && cfg && (
              <AuditSettings
                cfg={cfg}
                isHome={!voss}
                activeLayer={layer}
                editLayer={editLayer}
                saving={saving}
                onEditLayer={setEditLayer}
                onPatch={(patch) => void patchRecording(patch)}
              />
            )}
            <Button size="icon-xs" variant="ghost" tip="Refresh" onClick={() => void load()}>
              <RefreshCwIcon className="size-3.5" aria-hidden />
            </Button>
          </>
        }
      />
      {data && (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-5">
          {!recording && (
            <p className="flex items-center gap-2 px-2 text-body text-muted-foreground">
              Recording is paused
              {!skill && (
                <Button size="xs" variant="outline" disabled={saving} onClick={() => void patchRecording({ enabled: true })}>
                  Resume
                </Button>
              )}
            </p>
          )}

          <HostCallsTable
            events={events}
            controls={layer === "person" ? layerControls : layeredSettings?.effective.calls}
            layer={layer}
            layerControls={layerControls}
            onChange={(calls) =>
              void updateSettings({ calls }, { layer, resetKeys: ["calls"] }).catch(() => notify("Could not save this control"))
            }
          />
          {journal.length > 0 && <Journal entries={journal} showSkill={!skill} />}
          {findings.length > 0 && (
            <Findings
              findings={findings}
              {...(skill ? {} : { onOpenSkill: (name: string) => navigate(skillPlace(name, "/audit")) })}
            />
          )}
          <AuditEvents events={events} limits={cfg?.effective.thresholds ?? DEFAULT_THRESHOLDS} recording={recording} />
        </div>
      )}
    </div>
  )
}
