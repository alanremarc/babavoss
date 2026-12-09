// Archive retention settings and project clear controls inside the shell's Settings modal.
import { useCallback, useEffect, useState } from "react"
import { Button } from "../../../kit/components/button"
import type { Settings } from "../src/settings.ts"
import { Choose, Line, Section } from "./parts.tsx"

type Freeing = { tabs: number; sessions?: number; size: string; running?: string }
type ArchivePayload = {
  project: string | null
  session?: Freeing
  wholeProject?: Freeing
}

const DAYS = [7, 14, 30, 90, 365]
const MEGABYTES = [50, 100, 200, 500, 1000]

const around = (options: number[], value: number, label: (n: number) => string) =>
  [...new Set([...options, value])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: label(n) }))

const freeing = (f: Freeing) =>
  [`${f.tabs} closed tab${f.tabs === 1 ? "" : "s"}`, ...(f.sessions ? [`${f.sessions} ended session${f.sessions === 1 ? "" : "s"}`] : []), f.size].join(" · ")

export function Storage({ settings, save }: { settings: Settings; save: (patch: Partial<Settings>) => Promise<void> }) {
  const [archive, setArchive] = useState<ArchivePayload>()
  const [clearing, setClearing] = useState<"session" | "project">()
  const [error, setError] = useState<string>()

  const load = useCallback(() => {
    void fetch("/_/archive.json", { headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: ArchivePayload) => setArchive(data))
      .catch(() => {})
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const { days, megabytes } = settings.archive
  const keep = (change: Partial<Settings["archive"]>) => void save({ archive: { days, megabytes, ...change } }).then(load)

  const clear = async (scope: "session" | "project") => {
    setClearing(scope)
    setError(undefined)
    try {
      const res = await fetch("/_/archive.json", {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ scope }),
      })
      const data = (await res.json()) as ArchivePayload & { error?: string }

      if (!res.ok) setError(data.error ?? `HTTP ${res.status}`)
      else setArchive({ project: data.project, session: data.session, wholeProject: data.wholeProject })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setClearing(undefined)
    }
  }

  return (
    <Section title="Closed tabs">
      <p className="text-meta text-muted-foreground">
        A closed tab is kept read only, its state and its log, for the agent to read. How long, and how much, is yours in every project.
      </p>
      <Line label="Keep for" note="a closed tab, or a session that ended, goes this long after">
        <Choose label="Keep closed tabs for" value={String(days)} options={around(DAYS, days, (n) => `${n} d`)} set={(v) => keep({ days: Number(v) })} />
      </Line>
      <Line label="At most" note="past this, a project's oldest go first">
        <Choose
          label="Largest archive"
          value={String(megabytes)}
          options={around(MEGABYTES, megabytes, (n) => (n >= 1000 ? `${n / 1000} GB` : `${n} MB`))}
          set={(v) => keep({ megabytes: Number(v) })}
        />
      </Line>
      {archive?.project && (
        <div className="mt-2 flex flex-col gap-1 rounded-md border px-3 py-2" aria-label="Clear in this project">
          <span className="flex min-w-0 flex-col">
            <span className="font-medium text-foreground">Clear in this project only</span>
            <span className="truncate font-mono text-meta text-muted-foreground" title={archive.project}>
              {archive.project}
            </span>
          </span>
          <Clear
            label="This session"
            note="the tabs closed in this session"
            freeing={archive.session}
            busy={clearing === "session"}
            clear={() => clear("session")}
          />
          <Clear
            label="Every session of this project"
            note={archive.wholeProject?.running ?? "every session no agent runs in now, and the folders of those that ended"}
            freeing={archive.wholeProject}
            busy={clearing === "project"}
            clear={() => clear("project")}
          />
        </div>
      )}
      {error && <p role="alert" className="text-meta text-destructive">{error}</p>}
    </Section>
  )
}

function Clear({ label, note, freeing: what, busy, clear }: { label: string; note: string; freeing?: Freeing; busy: boolean; clear: () => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  const empty = !what || (!what.tabs && !what.sessions)

  return (
    <Line label={label} note={note}>
      {busy ? (
        <span className="text-muted-foreground">Clearing…</span>
      ) : empty ? (
        <span className="text-muted-foreground">{what ? "Nothing to clear" : "Measuring…"}</span>
      ) : asking ? (
        <span className="flex items-center gap-1">
          <Button variant="ghost" size="xs" onClick={() => setAsking(false)}>
            Cancel
          </Button>
          <Button variant="destructive" size="xs" onClick={() => void clear().finally(() => setAsking(false))}>
            Clear {what.size} for good
          </Button>
        </span>
      ) : (
        <Button variant="outline" size="xs" onClick={() => setAsking(true)}>
          Clear {freeing(what)}
        </Button>
      )}
    </Line>
  )
}
