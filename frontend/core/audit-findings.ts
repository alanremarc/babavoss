// What the audit found worth a look: its name, its figure, and the worst first

import type { DiagnosticFinding, DiagnosticKind, DiagnosticSeverity } from "../../sdk/contracts/index.ts"
import { formatKB, formatMs } from "./figures.ts"

export const FINDING_LABEL: Readonly<Record<DiagnosticKind, string>> = {
  view_bloat: "Large view",
  refusal_loop: "Refused again and again",
  conflict_churn: "Out of date again and again",
  slow_path: "Slow",
  undeclared_path: "Call not allowed",
  unnamed_call: "Call its firmware does not name",
  unstructured_fact: "One fact holds too much",
  unscoped_route: "Routes repeat the whole state",
  diff_amplification: "Small change, large diff",
  offered_action_refused: "Offered action refused",
  undocumented_action: "Action without a description",
  vague_answer: "Vague answer",
  noisy_gen_churn: "Change that shows nothing new",
  read_storm: "Read again without acting",
}

export function findingMetric(f: DiagnosticFinding): string {
  const raw = f.metric ?? f.count
  if (raw === undefined) {
    return ""
  }
  switch (f.kind) {
    case "view_bloat":
      return `${formatKB(raw)} KB`
    case "unstructured_fact":
      return raw > 64 ? `${formatKB(raw)} KB` : `depth ${Math.round(raw)}`
    case "diff_amplification":
      return `${Math.round(raw)}%`
    case "slow_path":
      return formatMs(raw)
    default:
      return `×${raw}`
  }
}

const WORST_FIRST: Readonly<Record<DiagnosticSeverity, number>> = { error: 0, warn: 1, info: 2 }

export function worstFirst(findings: readonly DiagnosticFinding[]): readonly DiagnosticFinding[] {
  return [...findings].sort((a, b) => WORST_FIRST[a.severity] - WORST_FIRST[b.severity])
}
