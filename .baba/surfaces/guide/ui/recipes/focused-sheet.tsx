// Interactive live specimen of the Focused Sheet screen recipe: zero sidebar, single thin header (page title turning
// into real clickable breadcrumbs on drill-down + right-hand icon toolbar & 2-click copy button), and a hairline sheet.
import { useState } from "react"
import { CheckCircle2Icon, ChevronRightIcon, FilterIcon, ListIcon, MonitorIcon, SmartphoneIcon } from "lucide-react"
import {
  cn,
  WorkbenchAddress,
  WorkbenchPage,
  WorkbenchSegments,
  WorkbenchSpacer,
  WorkbenchToolbar,
} from "babavoss/kit/index.ts"

type CheckRow = {
  id: string
  title: string
  status: "pass" | "warn"
  duration: string
  summary: string
  output: readonly string[]
}

const CHECKS: readonly CheckRow[] = [
  {
    id: "typecheck",
    title: "Typecheck",
    status: "pass",
    duration: "54ms",
    summary: "151 files checked with zero type errors.",
    output: ["bun check", "✓ No type errors in 151 files [54ms]"],
  },
  {
    id: "fast-specs",
    title: "Fast specs",
    status: "pass",
    duration: "1.24s",
    summary: "286 in-process specs passed across 35 files.",
    output: ["bun run spec", "286 pass · 0 fail · 4587 expects"],
  },
  {
    id: "border",
    title: "Package border",
    status: "pass",
    duration: "2ms",
    summary: "All project surfaces import strictly through package entries.",
    output: ["spec/border.spec.ts", "✓ 0 disallowed internal imports"],
  },
  {
    id: "bundle",
    title: "Bundle size",
    status: "warn",
    duration: "310ms",
    summary: "Virtual UI bundle built cleanly; optional syntax chunk is 184 KB gzipped.",
    output: ["shell ui build", "main.js 96 KB · theme.css 14 KB"],
  },
]

export function FocusedSheetRecipe() {
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [filter, setFilter] = useState<"all" | "warn">("all")
  const [pickedId, setPickedId] = useState<string>()
  const picked = CHECKS.find((row) => row.id === pickedId)
  const visible = filter === "warn" ? CHECKS.filter((row) => row.status === "warn") : CHECKS
  const uri = picked ? `/checks/${picked.id}` : "/checks"

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-foreground/[0.02]">
      <div className="pointer-events-none flex shrink-0 justify-center px-4 pt-3">
        <div
          role="toolbar"
          aria-label="Preview controls"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border bg-popover/95 px-2 py-1 shadow-xs backdrop-blur-xs"
        >
          <WorkbenchSegments
            label="Preview width"
            options={[
              { id: "wide", label: "Wide viewport", icon: <MonitorIcon aria-hidden /> },
              { id: "narrow", label: "Narrow sidekick", icon: <SmartphoneIcon aria-hidden /> },
            ]}
            value={viewport}
            set={setViewport}
          />
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-hidden p-3 sm:p-4">
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background shadow-xs transition-[max-width] duration-150 motion-reduce:transition-none",
            viewport === "narrow" ? "max-w-[420px]" : "max-w-full",
          )}
        >
          <WorkbenchToolbar label="Checks">
            {picked ? (
              <>
                <button
                  type="button"
                  className="min-w-0 truncate rounded-sm px-1 text-meta text-muted-foreground hover:text-foreground"
                  onClick={() => setPickedId(undefined)}
                >
                  Checks
                </button>
                <span aria-hidden className="text-meta text-muted-foreground/50">/</span>
                <span className="min-w-0 truncate px-1 text-body font-semibold">{picked.title}</span>
              </>
            ) : (
              <span className="min-w-0 truncate px-1 text-body font-semibold">Checks</span>
            )}
            <WorkbenchSpacer />
            {!picked && (
              <WorkbenchSegments
                label="Filter checks"
                options={[
                  { id: "all", label: "All checks", icon: <ListIcon aria-hidden /> },
                  { id: "warn", label: "Warnings only", icon: <FilterIcon aria-hidden /> },
                ]}
                value={filter}
                set={setFilter}
              />
            )}
            <WorkbenchAddress uri={uri} />
          </WorkbenchToolbar>

          {picked ? (
            <WorkbenchPage title={picked.title} aside={picked.duration} meta={picked.summary}>
              <div className="flex flex-col gap-1 border-t pt-3 font-mono text-meta text-muted-foreground">
                {picked.output.map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </div>
            </WorkbenchPage>
          ) : (
            <WorkbenchPage>
              <div className="divide-y divide-border/60 border-t border-b">
                {visible.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setPickedId(row.id)}
                    className="flex w-full items-center gap-2.5 py-2 text-start text-body transition-colors hover:bg-foreground/[0.03]"
                  >
                    <CheckCircle2Icon
                      aria-hidden
                      className={cn("size-glyph shrink-0", row.status === "pass" ? "text-success" : "text-warning")}
                    />
                    <span className="min-w-0 flex-1 truncate font-medium text-foreground">{row.title}</span>
                    <span className="shrink-0 font-mono text-meta text-muted-foreground tabular-nums">{row.duration}</span>
                    <ChevronRightIcon aria-hidden className="size-glyph shrink-0 text-muted-foreground/70" />
                  </button>
                ))}
              </div>
            </WorkbenchPage>
          )}
        </div>
      </div>
    </div>
  )
}
