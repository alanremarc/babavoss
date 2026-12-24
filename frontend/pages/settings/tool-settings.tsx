// The settings of one tool: its own page in a frame, or plain facts about the tool when it has none

import { cn } from "babavoss/ui"
import { fileAccessOf, settingsPageUrl } from "../../core/tool-settings.ts"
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

export function ToolSettingsPanel({ tool }: { readonly tool: string }) {
  const { bootstrap, here, resolvedDark, toolEntries, tools } = useStudio()
  const entry = toolEntries.find((e) => e.tool === tool)
  const apiTool = tools.find((s) => s.name === tool)

  if (apiTool?.hasSettings) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
        <iframe
          key={`${tool}:${here}`}
          title={`${tool} settings`}
          data-tool-settings-frame={tool}
          src={settingsPageUrl(tool, here ?? "", bootstrap.port)}
          style={{ colorScheme: resolvedDark ? "dark" : "light" }}
          className="block h-full w-full flex-1 border-0 bg-background"
        />
      </div>
    )
  }

  const pw = entry?.promptware
  const title = entry?.title ?? tool
  const summary = apiTool?.description || pw?.thesis || pw?.posture || entry?.description || ""
  const firmwareLabel = apiTool
    ? apiTool.hasUi
      ? "Has a screen"
      : "Has no screen"
    : "None"
  const access = fileAccessOf(apiTool)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 py-7">
        <section aria-label="About tool" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-meta font-semibold text-muted-foreground">About</h2>
            {summary && <p className="text-body text-foreground/85">{summary}</p>}
          </div>

          <div className="border-t border-border-subtle">
            <AboutRow label="Name" value={title !== tool ? `${title} (${tool})` : tool} />
            {apiTool?.versionLabel && <AboutRow label="Version" value={apiTool.versionLabel} mono />}
            <AboutRow label="Firmware" value={firmwareLabel} />
            <AboutRow label="Source" value="Folder" />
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
            {apiTool && <AboutRow label="Firmware file" value={apiTool.path} mono />}
            {apiTool && <AboutRow label="Firmware hash" value={apiTool.version.slice(0, 16)} mono />}
            {apiTool?.broken && <AboutRow label="Broken" value={apiTool.broken} />}
            {apiTool && (
              <AboutRow
                label="File access"
                value={access.length > 0 ? access.join(" · ") : "None declared"}
                mono={access.length > 0}
              />
            )}
          </div>
        </section>

        <p className="text-meta text-subtle-foreground">
          This tool does not declare custom settings.
        </p>
      </div>
    </div>
  )
}
