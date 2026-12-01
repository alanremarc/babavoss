// Project harness cards, their Git file status, and this session's connection.
import { useEffect, useState } from "react"
import type { Handle } from "../../../core/index.ts"
import type { CodexHookReview } from "../../../core/harness/codex-hooks.ts"
import { Button } from "../../../kit/components/button"
import type { HarnessConnection, HarnessFile } from "../../src/harness-connection.ts"
import { useLive, useTab } from "../../ui/tab.tsx"
import { Line, Section, useSettingAction } from "./parts.tsx"

type View = {
  checkConnection?: Handle
  changeHarness?: Handle
  connection?: HarnessConnection | null
  changingHarness?: string
  harnessError?: string
}

const installation = { configured: "Configured", missing: "Needs provisioning", disabled: "Disabled", "no-events": "No events enabled", unreadable: "Could not read" }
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
  const startupNote = connection?.recovered ? "The first prompt recovered the shell."
    : connection && !connection.startupHeard ? "Check project trust and hook approval before starting a new session." : undefined
  const error = view.harnessError ?? refused?.reason

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-meta text-muted-foreground">Start a new harness session after changing its project hooks.</p>
        <Button size="xs" variant="outline" disabled={!!changingHarness} onClick={() => void run("checkConnection", view.checkConnection, {})}>Refresh</Button>
      </div>
      {error && <p role="alert" className="text-meta text-destructive">{error}</p>}
      {connection ? connection.hooks.map((hook) => (
        <section key={hook.name} aria-label={hook.title} className="min-w-0 overflow-hidden rounded-lg border bg-card">
          <div className="flex items-center justify-between gap-3 p-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="text-large font-semibold">{hook.title}</h2>
              <p className="text-meta text-muted-foreground">{changingHarness === hook.name ? "Updating…" : installation[hook.status]}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              {(hook.status === "missing" || hook.status === "disabled") && (
                <Button size="xs" variant="outline" aria-label={`Add ${hook.title}`} disabled={!!changingHarness}
                  onClick={() => void run("changeHarness", view.changeHarness, { harness: hook.name, on: true })}>Add</Button>
              )}
              {(hook.status === "configured" || hook.status === "missing" || hook.status === "no-events") && (
                <Button size="xs" variant="outline" aria-label={`Remove ${hook.title}`} disabled={!!changingHarness}
                  onClick={() => void run("changeHarness", view.changeHarness, { harness: hook.name, on: false })}>Remove</Button>
              )}
            </div>
          </div>
          <table aria-label={`Files managed for ${hook.title}`} className="w-full border-t text-start text-meta">
            <thead className="bg-muted/40 text-muted-foreground">
              <tr><th scope="col" className="px-3 py-1.5 text-start font-medium">Project file</th>
                <th scope="col" className="px-3 py-1.5 text-start font-medium">Tracking</th>
                <th scope="col" className="px-3 py-1.5 text-start font-medium">State</th></tr>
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
          {hook.name === "codex" && hook.status === "configured" && <CodexHooks active={active} />}
        </section>
      )) : <p role="status" className="text-meta text-muted-foreground">{pending}</p>}
      <Section title="This session">
        <Line label="Startup hook" note={startupNote}>
          <span className="text-meta">{connection ? connection.startupHeard ? "Heard" : "Not heard" : pending}</span>
        </Line>
        <Line label="Agent command" note={connection && !connection.commandReached ? "Ask the agent to read the Baba root in this session, then refresh." : undefined}>
          <span className="text-meta">{connection ? connection.commandReached ? "Reached Baba" : "Not seen yet" : pending}</span>
        </Line>
      </Section>
    </div>
  )
}

/** A review of Codex's current commands, approved only by a direct gesture on this page. */
function CodexHooks({ active }: { active: boolean }) {
  const [review, setReview] = useState<CodexHookReview | null>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(() => new URLSearchParams(location.search).get("codexHookError"))
  const read = async (signal?: AbortSignal) => {
    setBusy(true)
    try {
      const result = await fetch("/_/codex-hooks", { signal })

      if (!signal?.aborted) setReview(result.status === 404 ? null : await result.json())
    } catch {
      if (!signal?.aborted) setReview({ status: "unavailable", reason: "Could not read Codex hook status. Run /hooks in an interactive Codex session." })
    } finally {
      if (!signal?.aborted) setBusy(false)
    }
  }

  useEffect(() => {
    if (!active) return

    const controller = new AbortController()

    void read(controller.signal)

    return () => controller.abort()
  }, [active])

  if (review === null) return null

  return (
    <div id="codex-hooks" className="flex flex-col gap-2 border-t p-3">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">Codex hook approval</h3>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => { setError(null); void read() }}>Refresh approval</Button>
      </div>
      {error && review?.status !== "approved" && <p role="alert" className="text-meta text-destructive">{error}</p>}
      <p role="status" className="text-meta">
        {review?.status === "approved" ? "Approved" : review?.status === "review" ? "Needs approval" : review?.reason ?? "Checking approval…"}
      </p>
      {review?.status === "review" && (
        <>
          <ul className="space-y-1 text-meta text-muted-foreground">
            {review.hooks.map(({ eventName, sourcePath }, index) => <li key={index}>{eventName} · <span className="break-all">{sourcePath}</span></li>)}
          </ul>
          <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-2 text-meta">{review.hooks[0]?.command}</pre>
          {review.review && window.top === window.self ? (
            <form method="post" action={`/_/codex-hooks?review=${review.review}`} onSubmit={(event) => {
              if (!event.nativeEvent.isTrusted) event.preventDefault()
            }}>
              <Button type="submit" size="sm" disabled={busy}>Approve Baba hooks</Button>
            </form>
          ) : <p className="text-meta text-muted-foreground">Run <code>/hooks</code> in an interactive Codex session to approve these hooks.</p>}
        </>
      )}
    </div>
  )
}
