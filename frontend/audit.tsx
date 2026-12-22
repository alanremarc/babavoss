// The Audit page: the record of what happened in a home, or with one skill, and what the person allows its calls to do

import { useCallback, useEffect, useMemo, useState } from "react"
import { RefreshCwIcon } from "lucide-react"
import { Button, cn, Segmented } from "babavoss/ui"
import type {
  ApiAuditResponse,
  ConfigLayer,
  DiagnosticFinding,
  DiagnosticKind,
  DiagnosticSeverity,
  JournalEntry,
} from "../sdk/contracts/index.ts"
import { AuditEvents } from "./audit-events.tsx"
import { type AuditWindow, DEFAULT_THRESHOLDS, formatKB, formatMs, withinWindow } from "./audit-record.ts"
import { type AuditConfigPatch, AuditSettings } from "./audit-settings.tsx"
import { babaName, timeAgo } from "./babas.ts"
import { useStudio } from "./context.tsx"
import { HeldCalls } from "./held-calls.tsx"
import { HostCallsTable } from "./host-calls-table.tsx"
import { Heading } from "./section.tsx"
import { RING } from "./skills/parts.tsx"
import { PageBar } from "./studio-page.tsx"
import { skillPlace } from "./studio-routes.ts"

const FINDING_LABEL: Readonly<Record<DiagnosticKind, string>> = {
  view_bloat: "Large view",
  refusal_loop: "Refused again and again",
  conflict_churn: "Out of date again and again",
  slow_path: "Slow",
  capability_denied: "Call not allowed",
  unstructured_fact: "One fact holds too much",
  unscoped_route: "Routes repeat the whole state",
  diff_amplification: "Small change, large diff",
  offered_action_refused: "Offered action refused",
  undocumented_action: "Action without a description",
  vague_answer: "Vague answer",
  noisy_gen_churn: "Change that shows nothing new",
  read_storm: "Read again without acting",
}

function findingMetric(f: DiagnosticFinding): string {
  const raw = f.metric ?? f.count
  if (raw === undefined) {
    return ""
  }
  switch (f.kind) {
    case "view_bloat":
      return `${formatKB(raw)} KB`
    case "unstructured_fact":
      return raw > 64 ? `${formatKB(raw)} KB` : `depth ${Math.round(raw)}`
    case "diff_amplification":
      return `${Math.round(raw)}%`
    case "slow_path":
      return formatMs(raw)
    default:
      return `×${raw}`
  }
}

const LINK = cn(
  "flex h-7 cursor-pointer items-center rounded-[5px] px-2 text-left text-body text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground",
  RING,
)

const JOURNAL_SHOWN = 4

/** The agents' own words: the one place here where text is the data. */
function Journal({ entries, showSkill }: { readonly entries: readonly JournalEntry[]; readonly showSkill: boolean }) {
  const { babas } = useStudio()
  const [whole, setWhole] = useState(false)
  const newestFirst = [...entries].reverse()
  const shown = whole ? newestFirst : newestFirst.slice(0, JOURNAL_SHOWN)

  return (
    <section aria-label="Journal" className="flex flex-col">
      <Heading title="Journal" count={entries.length} />
      <div className="flex flex-col gap-2.5 px-2 py-1">
        {shown.map((entry) => {
          const baba = babas.find((b) => b.babaId === entry.babaId)
          const about = [baba ? babaName(baba) : null, showSkill || !baba ? entry.skill : null].filter(Boolean)

          return (
            <div key={entry.ts + entry.text} className="flex flex-col gap-0.5">
              <p className={cn("text-body/relaxed text-pretty", entry.stale ? "text-muted-foreground" : "text-foreground")}>{entry.text}</p>
              <p className="flex flex-wrap gap-x-2 text-meta text-subtle-foreground">
                <time dateTime={entry.ts} title={new Date(entry.ts).toLocaleString()}>
                  {timeAgo(entry.ts)}
                </time>
                <span>{[...new Set(about)].join(" · ")}</span>
                {entry.after && (
                  <span title={entry.after.reason}>
                    after {entry.after.target.replace(/^host\./, "")} {entry.after.outcome}
                  </span>
                )}
                {entry.stale && <span>before the last build</span>}
              </p>
            </div>
          )
        })}
      </div>
      {entries.length > JOURNAL_SHOWN && (
        <button type="button" onClick={() => setWhole((cur) => !cur)} className={LINK}>
          {whole ? "Show fewer" : `${entries.length - JOURNAL_SHOWN} earlier`}
        </button>
      )}
    </section>
  )
}

const FINDINGS_SHOWN = 5
const WORST_FIRST: Readonly<Record<DiagnosticSeverity, number>> = { error: 0, warn: 1, info: 2 }

function Findings({ findings, onOpenSkill }: { readonly findings: readonly DiagnosticFinding[]; readonly onOpenSkill?: (skill: string) => void }) {
  const [whole, setWhole] = useState(false)
  const worstFirst = [...findings].sort((a, b) => WORST_FIRST[a.severity] - WORST_FIRST[b.severity])

  return (
    <section aria-label="Worth a look" className="flex flex-col">
      <Heading title="Worth a look" count={findings.length} />
      {(whole ? worstFirst : worstFirst.slice(0, FINDINGS_SHOWN)).map((f, i) => (
        <button
          key={`${f.kind}-${f.skill}-${f.target ?? ""}-${i}`}
          type="button"
          title={f.message}
          disabled={!onOpenSkill}
          onClick={() => onOpenSkill?.(f.skill)}
          className={cn(
            "grid h-7 grid-cols-[1.125rem_minmax(0,2fr)_minmax(0,3fr)_4rem] items-center gap-x-2.5 rounded-[5px] px-2 text-left text-body",
            RING,
            onOpenSkill && "cursor-pointer hover:bg-foreground/[0.07]",
          )}
        >
          <span aria-hidden className="grid size-4.5 place-items-center">
            <span
              className={cn(
                "size-1.5 rounded-full",
                f.severity === "error" ? "bg-destructive" : f.severity === "warn" ? "bg-warning" : "bg-foreground/25",
              )}
            />
          </span>
          <span className="truncate text-foreground">{FINDING_LABEL[f.kind]}</span>
          <span className="truncate text-meta text-muted-foreground">
            {[onOpenSkill ? f.skill : null, f.target].filter(Boolean).join(" · ")}
          </span>
          <span className="text-right text-meta text-muted-foreground tabular-nums">{findingMetric(f)}</span>
        </button>
      ))}
      {findings.length > FINDINGS_SHOWN && (
        <button type="button" onClick={() => setWhole((cur) => !cur)} className={cn(LINK, "pl-9")}>
          {whole ? "Show fewer" : `${findings.length - FINDINGS_SHOWN} more`}
        </button>
      )}
    </section>
  )
}

export function AuditPage({ skill }: { readonly skill?: string } = {}) {
  const { api, heldCalls, home, layeredSettings, navigate, notify, updateSettings } = useStudio()
  const [everyHome, setEveryHome] = useState(true)
  const [window, setWindow] = useState<AuditWindow>("all")
  const [editLayer, setEditLayer] = useState<"home" | "local">("local")
  const [data, setData] = useState<ApiAuditResponse | null>(null)
  const [saving, setSaving] = useState(false)

  // The user's own folder is where user-wide settings live, so its audit can also cover every home.
  const isUserHome = home.displayPath === "~"
  const showsAll = isUserHome && everyHome
  const layer: ConfigLayer = showsAll ? "user" : editLayer

  const load = useCallback(async () => {
    const params = new URLSearchParams({
      ...(skill ? { skill } : {}),
      ...(showsAll ? { scope: "all" } : { home: home.slug, scope: "home" }),
    })
    const res = await api<ApiAuditResponse>(`/__api/audit?${params}`).catch(() => null)
    if (res?.report) {
      setData(res)
    }
  }, [api, home.slug, showsAll, skill])

  useEffect(() => {
    void load()
  }, [load])

  const patchRecording = async (patch: AuditConfigPatch) => {
    setSaving(true)
    try {
      await api("/__api/audit/settings", {
        method: "PATCH",
        body: JSON.stringify({ ...patch, layer, home: home.slug }),
      })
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
                isHome={!showsAll}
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
          {isUserHome && (
            <Segmented
              label="Homes"
              size="xs"
              value={everyHome ? "all" : "this"}
              options={[
                { value: "all", label: "Every home" },
                { value: "this", label: "Only this one" },
              ]}
              onChange={(next) => setEveryHome(next === "all")}
              className="mx-2"
            />
          )}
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

          <HeldCalls calls={heldCalls} />
          <HostCallsTable
            events={events}
            controls={layer === "user" ? layerControls : layeredSettings?.effective.calls}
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
