// Settings of one skill: its own registered panel in a frame, or plain facts about the skill when it declares none

import { cn } from "babavoss/ui"
import type { ApiSkillSummary } from "../sdk/contracts/index.ts"
import type { SkillEntry } from "./skill-entry.ts"

function settingsHostIdFor(homeSlug?: string): string {
  if (!homeSlug) {
    return "baba-settings"
  }
  const clean = homeSlug
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 49)

  return clean ? `baba-settings-${clean}` : "baba-settings"
}

function listSkillCapabilities(apiSkill?: ApiSkillSummary): readonly string[] {
  if (!apiSkill) {
    return []
  }
  const caps = apiSkill.capabilities
  const out: string[] = []
  if (caps["host.fs.read"]) {
    out.push("host.fs.read")
  }
  if (caps["host.fs.write"]) {
    out.push("host.fs.write")
  }
  if (caps["host.fs.watch"]) {
    out.push("host.fs.watch")
  }

  return out
}

function AboutRow({ label, value, mono = false }: { readonly label: string; readonly value: string; readonly mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-border-subtle py-2.5 last:border-b-0">
      <span className="shrink-0 text-meta text-muted-foreground">{label}</span>
      <span className={cn("min-w-0 truncate text-right text-body text-foreground", mono && "font-mono text-meta")}>
        {value}
      </span>
    </div>
  )
}

export function SkillSettingsPanel({
  skill,
  entry,
  apiSkill,
  hasSettings,
  port,
  homeSlug,
  resolvedDark,
}: {
  readonly skill: string
  readonly entry?: SkillEntry
  readonly apiSkill?: ApiSkillSummary
  readonly hasSettings: boolean
  readonly port: number
  readonly homeSlug?: string
  readonly resolvedDark: boolean
}) {
  const hostId = settingsHostIdFor(homeSlug)
  const query = homeSlug ? `&__home=${encodeURIComponent(homeSlug)}` : ""
  const src = `http://${encodeURIComponent(skill)}.${hostId}.localhost:${port}/?__view=settings${query}`

  if (hasSettings) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
        <iframe
          key={`${skill}:${homeSlug ?? "user"}`}
          title={`${skill} settings`}
          data-skill-settings-frame={skill}
          src={src}
          style={{ colorScheme: resolvedDark ? "dark" : "light" }}
          className="block h-full w-full flex-1 border-0 bg-background"
        />
      </div>
    )
  }

  const pw = entry?.promptware
  const title = entry?.title ?? skill
  const summary = apiSkill?.description || pw?.thesis || pw?.posture || entry?.description || ""
  const blueprintLabel = apiSkill
    ? apiSkill.hasUi
      ? "Has a screen"
      : "Has no screen"
    : "None"
  const sourceLabel =
    apiSkill?.source === "global" || pw?.userHome ? "User (~)" : "Home"
  const caps = listSkillCapabilities(apiSkill)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 py-7">
        <section aria-label="About skill" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-meta font-semibold text-muted-foreground">About</h2>
            {summary && <p className="text-body text-foreground/85">{summary}</p>}
          </div>

          <div className="border-t border-border-subtle">
            <AboutRow label="Name" value={title !== skill ? `${title} (${skill})` : skill} />
            {apiSkill?.version && <AboutRow label="Version" value={apiSkill.version} mono />}
            <AboutRow label="Blueprint" value={blueprintLabel} />
            <AboutRow label="Source" value={sourceLabel} />
            {pw?.path && <AboutRow label="Path" value={pw.path} mono />}
            {pw && (
              <AboutRow
                label="Promptware"
                value={
                  pw.mapped
                    ? `Mapped · ${pw.budget.rootLines} root / ${pw.budget.gatedLines} gated lines`
                    : `Plain prose · ${pw.budget.rootLines} lines`
                }
              />
            )}
            {apiSkill?.bundleSha256 && (
              <AboutRow label="Bundle SHA-256" value={apiSkill.bundleSha256.slice(0, 16)} mono />
            )}
            {apiSkill && (
              <AboutRow
                label="File access"
                value={caps.length > 0 ? caps.join(" · ") : "None declared"}
                mono={caps.length > 0}
              />
            )}
          </div>
        </section>

        <p className="text-meta text-subtle-foreground">
          This skill does not declare custom settings.
        </p>
      </div>
    </div>
  )
}
