// The settings of one skill: its own page in a frame, or plain facts about the skill when it has none

import { cn } from "babavoss/ui"
import { fileAccessOf, settingsPageUrl } from "../../core/skill-settings.ts"
import { useStudio } from "../../tab/context.ts"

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

export function SkillSettingsPanel({ skill }: { readonly skill: string }) {
  const { bootstrap, home, resolvedDark, skillEntries, skills } = useStudio()
  const entry = skillEntries.find((e) => e.skill === skill)
  const apiSkill = skills.find((s) => s.name === skill)

  if (apiSkill?.hasSettings) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
        <iframe
          key={`${skill}:${home.slug}`}
          title={`${skill} settings`}
          data-skill-settings-frame={skill}
          src={settingsPageUrl(skill, home.slug, bootstrap.port)}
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
  const access = fileAccessOf(apiSkill)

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
            {apiSkill?.versionLabel && <AboutRow label="Version" value={apiSkill.versionLabel} mono />}
            <AboutRow label="Blueprint" value={blueprintLabel} />
            <AboutRow label="Source" value="Home" />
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
            {apiSkill && <AboutRow label="Firmware" value={apiSkill.path} mono />}
            {apiSkill && <AboutRow label="Firmware hash" value={apiSkill.version.slice(0, 16)} mono />}
            {apiSkill?.broken && <AboutRow label="Broken" value={apiSkill.broken} />}
            {apiSkill && (
              <AboutRow
                label="File access"
                value={access.length > 0 ? access.join(" · ") : "None declared"}
                mono={access.length > 0}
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
