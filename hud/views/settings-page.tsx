// The settings page: the daemon at work, its login service, the appearance, and the strip

import { useEffect, useState } from "react"
import type { ReactNode } from "react"
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"
import type { ServiceActionRequest, StatusResponse } from "../contracts/index.ts"
import { formatBytes } from "../core/format.ts"
import { Badge } from "../ui/badge.tsx"
import { Button } from "../ui/button.tsx"
import { cn } from "../ui/cn.ts"
import { Segmented } from "../ui/segmented.tsx"
import { Switch } from "../ui/switch.tsx"
import { useHud } from "./context.ts"
import { PageShell } from "./page-shell.tsx"

const STATUS_EVERY_MS = 5_000

function Section({
  title,
  isHighlighted,
  children,
}: {
  readonly title: string
  readonly isHighlighted?: boolean
  readonly children: ReactNode
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="text-muted-foreground">{title}</h2>
      <div
        className={cn(
          "flex flex-col rounded-xl border border-border bg-card",
          isHighlighted && "border-warning/50 bg-warning/5"
        )}
      >
        {children}
      </div>
    </section>
  )
}

function Row({
  name,
  about,
  children,
}: {
  readonly name: string
  readonly about?: string
  readonly children: ReactNode
}) {
  return (
    <div className="flex min-h-11 items-center gap-4 px-3 py-2 not-first:border-t not-first:border-border-subtle">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{name}</span>
        {about && <span className="text-muted-foreground">{about}</span>}
      </div>
      {children}
    </div>
  )
}

function Daemon({ status }: { readonly status: StatusResponse }) {
  const facts = [
    ["Version", status.version],
    ["Port", String(status.port)],
    ["Data directory", status.dataDir],
    ["Dist directory", status.distDir],
    ["Active sessions", `${status.activeSessions} of ${status.totalSessions}`],
    ["Memory", formatBytes(status.memoryBytes)],
  ] as const

  return (
    <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 p-3">
      {facts.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-all tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function LoginService({ status }: { readonly status: StatusResponse }) {
  const { attempt, client, data } = useHud()
  const [isBusy, setIsBusy] = useState(false)
  const { installed, supported, unitFile } = status.service

  const apply = async (action: ServiceActionRequest["action"]) => {
    setIsBusy(true)
    await attempt(() => client.applyService(action))
    await data.refreshStatus()
    setIsBusy(false)
  }

  const about = !supported
    ? "This system has no login service that Baba Voss can use."
    : installed
      ? (unitFile ?? "Baba Voss starts when you log in.")
      : "Baba Voss now runs until you log out or stop it. Install the service to start it at every login."

  return (
    <Section title="Login service" isHighlighted={status.ephemeral && supported}>
      <Row name="Start at login" about={about}>
        {status.ephemeral && <Badge variant="warning">temporary</Badge>}
        {supported && (
          <Button
            variant={installed ? "outline" : "default"}
            disabled={isBusy}
            onClick={() => void apply(installed ? "remove" : "install")}
          >
            {installed ? "Remove service" : "Install service"}
          </Button>
        )}
      </Row>
    </Section>
  )
}

export function SettingsPage() {
  const { attempt, bootstrap, data } = useHud()
  const { patchSettings, refreshStatus, settings, status } = data

  useEffect(() => {
    void refreshStatus()
    const timer = setInterval(() => void refreshStatus(), STATUS_EVERY_MS)

    return () => clearInterval(timer)
  }, [refreshStatus])

  return (
    <PageShell>
      <h1 className="text-lg font-semibold">Settings</h1>
      {status && <LoginService status={status} />}
      <Section title="Appearance">
        <Row name="Mode">
          <Segmented
            label="Mode"
            value={settings.appearance}
            options={[
              { value: "system", label: "System", icon: <MonitorIcon /> },
              { value: "light", label: "Light", icon: <SunIcon /> },
              { value: "dark", label: "Dark", icon: <MoonIcon /> },
            ]}
            onChange={(appearance) => void attempt(() => patchSettings({ appearance }))}
          />
        </Row>
        <Row name="Strip above the program" about="When hidden, it shows while you point at the top edge.">
          <Switch
            aria-label="Strip above the program"
            checked={settings.showStrip}
            onCheckedChange={(showStrip) => void attempt(() => patchSettings({ showStrip }))}
          />
        </Row>
      </Section>
      <Section title={`Daemon on ${status?.machineName ?? bootstrap.machineName}`}>
        {status ? <Daemon status={status} /> : <p className="p-3 text-muted-foreground">Reading its status</p>}
      </Section>
    </PageShell>
  )
}
