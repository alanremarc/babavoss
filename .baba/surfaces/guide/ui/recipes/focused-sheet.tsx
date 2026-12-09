// Interactive live specimen of Layer 1 `frame/sheet` (`Frame.Sheet` + `Header.Crumb` + `Content.List` → `Content.Prose`).
import { useState } from "react"
import { CheckCircle2Icon, FilterIcon, ListIcon } from "lucide-react"
import { cn, Content, Frame, Header } from "babavoss/kit/index.ts"
import { PreviewFrame } from "./preview-box.tsx"

type CheckRow = {
  id: string
  title: string
  status: "pass" | "warn"
  duration: string
  summary: string
  output: readonly string[]
}

const CHECKS: readonly CheckRow[] = [
  { id: "typecheck", title: "Typecheck", status: "pass", duration: "54ms", summary: "154 files checked with zero type errors.", output: ["bun check", "✓ No type errors in 154 files [54ms]"] },
  { id: "fast-specs", title: "Fast specs", status: "pass", duration: "1.24s", summary: "286 in-process specs passed across 35 files.", output: ["bun run spec", "286 pass · 0 fail · 4591 expects"] },
  { id: "border", title: "Package border", status: "pass", duration: "2ms", summary: "All project surfaces import strictly through package entries.", output: ["spec/border.spec.ts", "✓ 0 disallowed internal imports"] },
  { id: "bundle", title: "Bundle size", status: "warn", duration: "310ms", summary: "Virtual UI bundle built cleanly; optional syntax chunk is 184 KB gzipped.", output: ["shell ui build", "main.js 96 KB · theme.css 14 KB"] },
]

export function FocusedSheetRecipe() {
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [filter, setFilter] = useState<"all" | "warn">("all")
  const [pickedId, setPickedId] = useState<string>()
  const picked = CHECKS.find((row) => row.id === pickedId)
  const visible = filter === "warn" ? CHECKS.filter((row) => row.status === "warn") : CHECKS
  const uri = picked ? `/checks/${picked.id}` : "/checks"

  return (
    <PreviewFrame viewport={viewport} onViewport={setViewport}>
      <Frame.Sheet
        headerLabel="Checks"
        headerNav={
          picked ? (
            <>
              <Header.Crumb label="Checks" onClick={() => setPickedId(undefined)} />
              <span className="min-w-0 truncate px-1 text-body font-semibold">{picked.title}</span>
            </>
          ) : (
            <span className="min-w-0 truncate px-1 text-body font-semibold">Checks</span>
          )
        }
        headerTools={
          <>
            {!picked && (
              <Header.Segments
                label="Filter checks"
                options={[
                  { id: "all", label: "All checks", icon: <ListIcon aria-hidden /> },
                  { id: "warn", label: "Warnings only", icon: <FilterIcon aria-hidden /> },
                ]}
                value={filter}
                set={setFilter}
              />
            )}
            <Header.Copy uri={uri} />
          </>
        }
      >
        {picked ? (
          <Content.Prose title={picked.title} aside={picked.duration} meta={picked.summary}>
            <div className="flex flex-col gap-1 border-t pt-3 font-mono text-meta text-muted-foreground">
              {picked.output.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          </Content.Prose>
        ) : (
          <Content.List>
            {visible.map((row) => (
              <Content.Row
                key={row.id}
                leading={
                  <CheckCircle2Icon
                    aria-hidden
                    className={cn("size-glyph", row.status === "pass" ? "text-success" : "text-warning")}
                  />
                }
                title={row.title}
                meta={row.duration}
                drill
                onClick={() => setPickedId(row.id)}
              />
            ))}
          </Content.List>
        )}
      </Frame.Sheet>
    </PreviewFrame>
  )
}
