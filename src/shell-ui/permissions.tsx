// Human-only SHA-256-pinned Capability Permissions view inside BabaShell's Frame.Sheet

import { ShieldAlertIcon, ShieldCheckIcon } from "lucide-react"
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Content, Frame } from "babavoss/ui"
import { useShell } from "./context.tsx"
import { Column, Head, Places } from "./skills/parts.tsx"

export function PermissionsPage() {
  const { skills, pendingPermissions, permitSkill, revokeSkill } = useShell()

  return (
    <Frame.Sheet headerLabel="Permissions" headerNav={<Places meta="human-only" />}>
      <Content.Prose>
        <Column>
          <p className="text-meta text-muted-foreground">
            Every host capability grant is pinned to the skill bundle&apos;s SHA-256 hash. Agents cannot approve grants.
          </p>

          {pendingPermissions.length > 0 && (
            <section className="flex flex-col gap-2">
              <Head title="Pending denials" count={pendingPermissions.length} tone="text-warning" />
              {pendingPermissions.map((alert) => (
                <Alert key={`${alert.skill}:${alert.capability}`}>
                  <ShieldAlertIcon />
                  <AlertTitle>
                    {alert.skill} requested <code className="font-mono">{alert.capability}</code>
                  </AlertTitle>
                  <AlertDescription>
                    Target: <code className="font-mono">{alert.target}</code> — {alert.reason}
                  </AlertDescription>
                  <AlertAction>
                    <Button size="xs" onClick={() => void permitSkill(alert.skill)}>
                      Approve {alert.skill}
                    </Button>
                  </AlertAction>
                </Alert>
              ))}
            </section>
          )}

          <section className="flex flex-col">
            <Head title="Skill grants" count={skills.length} />
            <div className="divide-y divide-border/60 border-y border-border/60">
              {skills.map((s) => {
                const caps = Object.keys(s.capabilities)

                return (
                  <div key={s.name} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-body font-medium text-foreground">{s.name}</span>
                        <Badge variant={s.grantStatus === "granted" ? "secondary" : "outline"} className="font-mono text-badge">
                          {s.grantStatus === "granted" && <ShieldCheckIcon className="mr-1 size-3 text-success" />}
                          {s.grantStatus}
                        </Badge>
                      </div>
                      <div className="mt-0.5 font-mono text-badge text-muted-foreground">
                        {s.mode} · {s.bundleSha256.slice(0, 14)} · caps: {caps.length ? caps.join(", ") : "none"}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {caps.length > 0 && (
                        <Button size="xs" onClick={() => void permitSkill(s.name)}>
                          Approve
                        </Button>
                      )}
                      {s.grantStatus !== "none" && (
                        <Button size="xs" variant="outline" onClick={() => void revokeSkill(s.name)}>
                          Revoke
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        </Column>
      </Content.Prose>
    </Frame.Sheet>
  )
}
