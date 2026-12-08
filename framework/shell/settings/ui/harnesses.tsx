// Project harness skill provisioning cards and their Git file status.
import { useEffect } from "react"
import type { Handle } from "../../../core/index.ts"
import { Button } from "../../../kit/components/button"
import type { HarnessConnection, HarnessFile } from "../../src/harness-connection.ts"
import { useLive, useTab } from "../../ui/tab.tsx"
import { useSettingAction } from "./parts.tsx"

type View = {
  checkConnection?: Handle
  changeHarness?: Handle
  connection?: HarnessConnection | null
  changingHarness?: string
  harnessError?: string
}

const installation = { configured: "Provisioned", missing: "Needs provisioning", disabled: "Disabled", unreadable: "Could not read" }
const tracking = { tracked: "Tracked", untracked: "Untracked", ignored: "Ignored", unavailable: "Unavailable" } satisfies Record<HarnessFile["tracking"], string>
const status = { clean: "Clean", dirty: "Dirty", absent: "Absent", "not-applicable": "—", unavailable: "—" } satisfies Record<HarnessFile["status"], string>

export function Harnesses() {
  const { view } = useLive<View>("/harnesses")
  const { active, call } = useTab()
  const { run, refused } = useSettingAction("/harnesses")
  const ready = !!view?.checkConnection

  useEffect(() => {
    if (active && ready) void call("/harnesses", "checkConnection", {}).catch(() => {})
  }, [active, ready, call])

  if (!view) return null
  if (!view.checkConnection) return <p className="text-muted-foreground">This session has no Baba project.</p>

  const { connection, changingHarness } = view
  const pending = connection === null ? "Unavailable" : "Checking…"
  const error = view.harnessError ?? refused?.reason

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-meta text-muted-foreground">Each enabled harness gets Baba&apos;s skill file — no project hooks are installed.</p>
        <Button size="xs" variant="outline" disabled={!!changingHarness} onClick={() => void run("checkConnection", view.checkConnection, {})}>
          Refresh
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-meta text-destructive">
          {error}
        </p>
      )}
      {connection ? (
        connection.hooks.map((hook) => (
          <section key={hook.name} aria-label={hook.title} className="min-w-0 overflow-hidden rounded-lg border bg-card">
            <div className="flex items-center justify-between gap-3 p-3">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-large font-semibold">{hook.title}</h2>
                <p className="text-meta text-muted-foreground">{changingHarness === hook.name ? "Updating…" : installation[hook.status]}</p>
              </div>
              <div className="flex shrink-0 gap-2">
                {(hook.status === "missing" || hook.status === "disabled") && (
                  <Button
                    size="xs"
                    variant="outline"
                    aria-label={`Add ${hook.title}`}
                    disabled={!!changingHarness}
                    onClick={() => void run("changeHarness", view.changeHarness, { harness: hook.name, on: true })}
                  >
                    Add
                  </Button>
                )}
                {(hook.status === "configured" || hook.status === "missing") && (
                  <Button
                    size="xs"
                    variant="outline"
                    aria-label={`Remove ${hook.title}`}
                    disabled={!!changingHarness}
                    onClick={() => void run("changeHarness", view.changeHarness, { harness: hook.name, on: false })}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>
            <table aria-label={`Files managed for ${hook.title}`} className="w-full border-t text-start text-meta">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-1.5 text-start font-medium">
                    Project file
                  </th>
                  <th scope="col" className="px-3 py-1.5 text-start font-medium">
                    Tracking
                  </th>
                  <th scope="col" className="px-3 py-1.5 text-start font-medium">
                    State
                  </th>
                </tr>
              </thead>
              <tbody>
                {hook.files.map((file) => (
                  <tr key={file.path} className="border-t">
                    <td className="break-all px-3 py-1.5 font-mono">{file.path}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{tracking[file.tracking]}</td>
                    <td className={file.status === "dirty" ? "px-3 py-1.5 text-warning" : "px-3 py-1.5 text-muted-foreground"}>{status[file.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))
      ) : (
        <p role="status" className="text-meta text-muted-foreground">
          {pending}
        </p>
      )}
    </div>
  )
}
