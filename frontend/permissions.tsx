// Layered SHA-256-pinned Capability Permissions view: User global (~/.surface) and Project (.baba/ git-tracked + .local override)

import { useCallback, useEffect, useState } from "react"
import { ArrowLeftIcon, GitBranchIcon, LaptopIcon, RotateCcwIcon, ShieldAlertIcon, ShieldCheckIcon, ShieldOffIcon, UserIcon } from "lucide-react"
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Content } from "babavoss/ui"
import type { ApiPermissionsResponse, ApiSkillSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { Column, Head } from "./skills/parts.tsx"

function LayerPill({ skill }: { readonly skill: ApiSkillSummary }) {
  if (skill.revokedLocally) {
    return (
      <Badge variant="destructive" className="font-mono text-badge">
        <ShieldOffIcon className="mr-1 size-3" aria-hidden />
        revoked · local
      </Badge>
    )
  }
  if (skill.grantStatus === "granted") {
    const layerLabel =
      skill.grantLayer === "project"
        ? "workspace · git"
        : skill.grantLayer === "local"
          ? "local"
          : "user"

    return (
      <Badge variant="secondary" className="font-mono text-badge">
        <ShieldCheckIcon className="mr-1 size-3 text-success" aria-hidden />
        {layerLabel}
      </Badge>
    )
  }
  if (skill.grantStatus === "stale") {
    return (
      <Badge variant="outline" className="font-mono text-badge text-warning">
        stale · {skill.grantLayer ?? "grant"}
      </Badge>
    )
  }

  return (
    <Badge variant="outline" className="font-mono text-badge text-muted-foreground">
      none
    </Badge>
  )
}

export function PermissionsPage() {
  const { api, activeProject, settings, permitSkill, revokeSkill, navigate } = useStudio()
  const [data, setData] = useState<ApiPermissionsResponse | null>(null)
  const [busySkill, setBusySkill] = useState<string | null>(null)

  const projectSlug = activeProject?.slug
  const isProject = Boolean(projectSlug)
  const guardrails = settings.guardrails ?? "audit"

  const load = useCallback(async () => {
    try {
      const query = projectSlug
        ? `?project=${encodeURIComponent(projectSlug)}&scope=project`
        : "?scope=user"
      const res = await api<ApiPermissionsResponse & { error?: unknown }>(`/__api/permissions${query}`)

      if (res && typeof res === "object" && !("error" in res) && Array.isArray(res.skills)) {
        setData(res)
      }
    } catch {
      // Ignore transient load errors
    }
  }, [api, projectSlug])

  useEffect(() => {
    void load()
  }, [load])

  const runAction = async (skill: string, fn: () => Promise<void>) => {
    setBusySkill(skill)
    try {
      await fn()
      await load()
    } finally {
      setBusySkill(null)
    }
  }

  const skills = data?.skills ?? []
  const pending = data?.pending ?? []

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <Content.Prose>
        <Column>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button size="xs" variant="ghost" onClick={() => navigate("/settings")} className="-ml-2 text-muted-foreground hover:text-foreground">
                <ArrowLeftIcon className="size-3" aria-hidden />
                <span>Settings</span>
              </Button>
              <span aria-hidden className="text-meta text-muted-foreground/40">/</span>
              <h1 className="text-body font-semibold text-foreground">Permissions</h1>
            </div>
            <span className="font-mono text-meta text-muted-foreground">{guardrails}</span>
          </div>
          <section className="flex flex-col gap-1.5">
            <p className="text-meta text-muted-foreground">
              {guardrails === "audit"
                ? "Audit-first mode (default): declared capabilities run within their manifest bounds and log to the audit trace without blocking. Revoke any skill below to block it locally, or switch Guardrails to Exec & Net / Strict in Settings."
                : guardrails === "exec_net"
                  ? "Exec & Net guardrails: workspace file capabilities run audit-first; shell commands (host.exec) and network calls (host.net) require SHA-256-pinned approval below."
                  : isProject
                    ? "Strict guardrails: all capabilities require SHA-256-pinned approval from .baba/permissions.json or .baba/permissions.local.json."
                    : "Strict guardrails: all user-level skill capabilities require SHA-256-pinned approval below. Agents cannot approve grants."}
            </p>
            {data?.files && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-badge text-muted-foreground/80">
                {data.files.user && (
                  <span className="inline-flex items-center gap-1">
                    <UserIcon className="size-3" aria-hidden />
                    <span>{data.files.user}</span>
                  </span>
                )}
                {data.files.project && (
                  <span className="inline-flex items-center gap-1">
                    <GitBranchIcon className="size-3" aria-hidden />
                    <span>.baba/permissions.json</span>
                    <span className="opacity-65">(git)</span>
                  </span>
                )}
                {data.files.local && (
                  <span className="inline-flex items-center gap-1">
                    <LaptopIcon className="size-3" aria-hidden />
                    <span>.baba/permissions.local.json</span>
                    <span className="opacity-65">(local)</span>
                  </span>
                )}
              </div>
            )}
          </section>

          {pending.length > 0 && (
            <section className="flex flex-col gap-2">
              <Head title="Pending denials" count={pending.length} tone="text-warning" />
              {pending.map((alert) => (
                <Alert key={`${alert.skill}:${alert.capability}:${alert.pageId}`}>
                  <ShieldAlertIcon />
                  <AlertTitle>
                    {alert.skill} requested <code className="font-mono">{alert.capability}</code>
                  </AlertTitle>
                  <AlertDescription>
                    Target: <code className="font-mono">{alert.target}</code> — {alert.reason}
                  </AlertDescription>
                  <AlertAction className="flex gap-1">
                    {isProject && projectSlug ? (
                      <>
                        <Button
                          size="xs"
                          disabled={busySkill === alert.skill}
                          onClick={() => void runAction(alert.skill, () => permitSkill(alert.skill, { layer: "local", projectSlug }))}
                        >
                          Approve local
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={busySkill === alert.skill}
                          onClick={() => void runAction(alert.skill, () => permitSkill(alert.skill, { layer: "project", projectSlug }))}
                        >
                          Approve git
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="xs"
                        disabled={busySkill === alert.skill}
                        onClick={() => void runAction(alert.skill, () => permitSkill(alert.skill, { layer: "user" }))}
                      >
                        Approve {alert.skill}
                      </Button>
                    )}
                  </AlertAction>
                </Alert>
              ))}
            </section>
          )}

          <section className="flex flex-col">
            <Head title={isProject ? "Project page grants" : "User page grants"} count={skills.length} />
            {skills.length === 0 ? (
              <p className="border-y border-border/60 py-3 text-body text-muted-foreground">
                {isProject
                  ? "No workspace skill pages with capabilities found in this directory."
                  : "No user-level skill pages found in ~/."}
              </p>
            ) : (
              <div className="divide-y divide-border/60 border-y border-border/60">
                {skills.map((s) => {
                  const caps = Object.keys(s.capabilities)
                  const hasTracked = Boolean(s.byLayer?.project)
                  const hasLocal = Boolean(s.byLayer?.local)
                  const busy = busySkill === s.name

                  return (
                    <div key={s.name} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-body font-medium text-foreground">{s.name}</span>
                          <LayerPill skill={s} />
                          {hasTracked && hasLocal && (
                            <span className="font-mono text-badge text-muted-foreground">
                              {s.revokedLocally ? "overrides git grant" : "local overrides git"}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-badge text-muted-foreground">
                          {s.mode} · {s.bundleSha256.slice(0, 14)} · caps: {caps.length ? caps.join(", ") : "none"}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {isProject && projectSlug ? (
                          <>
                            {caps.length > 0 && (
                              <>
                                <Button
                                  size="xs"
                                  variant={s.grantLayer === "local" && s.grantStatus === "granted" ? "secondary" : "default"}
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction(s.name, () => permitSkill(s.name, { layer: "local", projectSlug }))
                                  }
                                >
                                  Local
                                </Button>
                                <Button
                                  size="xs"
                                  variant={s.grantLayer === "project" && s.grantStatus === "granted" ? "secondary" : "outline"}
                                  disabled={busy || s.mode === "dev"}
                                  tip={
                                    s.mode === "dev"
                                      ? "Pack this page before saving to git-tracked .baba/permissions.json"
                                      : "Save SHA-256-pinned grant to git-tracked .baba/permissions.json"
                                  }
                                  onClick={() =>
                                    void runAction(s.name, () => permitSkill(s.name, { layer: "project", projectSlug }))
                                  }
                                >
                                  <GitBranchIcon className="size-3" aria-hidden />
                                  <span>Workspace</span>
                                </Button>
                              </>
                            )}
                            {hasLocal && (
                              <Button
                                size="xs"
                                variant="ghost"
                                disabled={busy}
                                tip="Clear local override (inherit from workspace git layer)"
                                onClick={() =>
                                  void runAction(s.name, () =>
                                    revokeSkill(s.name, { layer: "local", projectSlug, resetLocal: true }),
                                  )
                                }
                              >
                                <RotateCcwIcon className="size-3" aria-hidden />
                                <span>Reset local</span>
                              </Button>
                            )}
                            {hasTracked && !s.revokedLocally && (
                              <Button
                                size="xs"
                                variant="ghost"
                                disabled={busy}
                                tip="Revoke locally without modifying git"
                                onClick={() =>
                                  void runAction(s.name, () => revokeSkill(s.name, { layer: "local", projectSlug }))
                                }
                              >
                                Block locally
                              </Button>
                            )}
                            {hasTracked && (
                              <Button
                                size="xs"
                                variant="ghost"
                                disabled={busy}
                                className="text-muted-foreground hover:text-destructive"
                                tip="Remove grant from git-tracked .baba/permissions.json"
                                onClick={() =>
                                  void runAction(s.name, () => revokeSkill(s.name, { layer: "project", projectSlug }))
                                }
                              >
                                Remove git
                              </Button>
                            )}
                          </>
                        ) : (
                          <>
                            {caps.length > 0 && (
                              <Button
                                size="xs"
                                disabled={busy}
                                onClick={() => void runAction(s.name, () => permitSkill(s.name, { layer: "user" }))}
                              >
                                Approve
                              </Button>
                            )}
                            {s.grantStatus !== "none" && (
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={busy}
                                onClick={() => void runAction(s.name, () => revokeSkill(s.name, { layer: "user" }))}
                              >
                                Revoke
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </Column>
      </Content.Prose>
    </div>
  )
}
