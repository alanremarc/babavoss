// What the audit found that is worth a look, worst first

import { useState } from "react"
import { cn } from "babavoss/ui"
import type { DiagnosticFinding } from "../../../sdk/contracts/index.ts"
import { FINDING_LABEL, findingMetric, worstFirst } from "../../core/audit-findings.ts"
import { Heading } from "../../parts/heading.tsx"
import { RING } from "../../parts/ring.ts"
import { MoreButton } from "./more-button.tsx"

const SHOWN = 5

export function Findings({ findings, onOpenSkill }: { readonly findings: readonly DiagnosticFinding[]; readonly onOpenSkill?: (skill: string) => void }) {
  const [whole, setWhole] = useState(false)
  const sorted = worstFirst(findings)

  return (
    <section aria-label="Worth a look" className="flex flex-col">
      <Heading title="Worth a look" count={findings.length} />
      {(whole ? sorted : sorted.slice(0, SHOWN)).map((f, i) => (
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
      {findings.length > SHOWN && (
        <MoreButton whole={whole} more={`${findings.length - SHOWN} more`} className="pl-9" onChange={setWhole} />
      )}
    </section>
  )
}
