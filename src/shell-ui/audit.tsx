// Live Audit & Self-Diagnostics view inside BabaShell's Frame.Sheet

import { useEffect, useState } from "react"
import { RefreshCwIcon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle, Badge, Button, Content, Frame, Input } from "babavoss/ui"
import type { ApiAuditResponse, AuditEvent } from "../contracts/index.ts"
import { useShell } from "./context.tsx"
import { Column, Head, Places } from "./skills/parts.tsx"

function describeEvent(ev: AuditEvent): string {
  if (ev.kind === "view") {
    return `${ev.route} gen=${ev.gen} (${ev.viewBytes}B, ${ev.latencyMs}ms)`
  }
  if (ev.kind === "act") {
    return `${ev.handle} -> ${ev.status} (g${ev.genBefore}->g${ev.genAfter})`
  }
  if (ev.kind === "syscall") {
    return `${ev.capability} [${ev.decision}] ${ev.target}${ev.reason ? ` (${ev.reason})` : ""}`
  }

  return `${ev.from} -> ${ev.to} (${ev.reason})`
}

export function AuditPage() {
  const { api } = useShell()
  const [filter, setFilter] = useState("")
  const [data, setData] = useState<ApiAuditResponse | null>(null)

  const load = async (pageIdFilter = filter) => {
    try {
      const q = pageIdFilter.trim() ? `?pageId=${encodeURIComponent(pageIdFilter.trim())}` : ""
      const res = await api<ApiAuditResponse & { error?: unknown }>(`/__api/audit${q}`)

      if (res && typeof res === "object" && !("error" in res) && res.report) {
        setData(res)
      }
    } catch {
      // Ignore transient load errors (e.g. during host restart)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const findings = data?.report?.findings ?? []
  const events = data?.events ?? []

  return (
    <Frame.Sheet
      headerLabel="Audit"
      headerNav={<Places meta={data ? `${data.report.totalEvents} events` : undefined} />}
      headerTools={
        <div className="flex items-center gap-1.5">
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void load(filter)}
            placeholder="Filter pageId…"
            className="h-6 w-36 font-mono text-meta"
          />
          <Button size="icon-xs" variant="ghost" tip="Refresh audit" onClick={() => void load(filter)}>
            <RefreshCwIcon className="size-3.5" />
          </Button>
        </div>
      }
    >
      <Content.Prose>
        <Column>
          <section className="flex flex-col gap-2">
            <Head title="Self-diagnostics" count={findings.length} />
            {findings.length === 0 ? (
              <p className="text-body text-muted-foreground">Clean — no view bloat, refusal loops, conflict churn, or capability denials flagged.</p>
            ) : (
              findings.map((f, i) => (
                <Alert key={`${f.kind}-${i}`} variant={f.severity === "error" ? "destructive" : "default"}>
                  <AlertTitle>
                    {f.skill} · {f.kind}
                  </AlertTitle>
                  <AlertDescription>{f.message}</AlertDescription>
                </Alert>
              ))
            )}
          </section>

          <section className="flex flex-col">
            <Head title="Recent events" count={events.length} />
            {events.length === 0 ? (
              <p className="text-body text-muted-foreground">No audit events recorded yet.</p>
            ) : (
              <div className="divide-y divide-border/60 border-y border-border/60 font-mono text-meta">
                {events.slice(-80).reverse().map((ev, i) => (
                  <div key={`${ev.ts}-${i}`} className="flex items-baseline gap-2.5 py-1.5">
                    <span className="shrink-0 text-badge text-muted-foreground tabular-nums">{ev.ts.slice(11, 19)}</span>
                    <span className="shrink-0 text-badge text-foreground/80">{ev.pageId}</span>
                    <Badge variant="secondary" className="shrink-0 text-badge">
                      {ev.kind}
                    </Badge>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">
                      <span className="text-foreground">{ev.skill}</span> {describeEvent(ev)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </Column>
      </Content.Prose>
    </Frame.Sheet>
  )
}
