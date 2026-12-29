// Say what a Voss call did and what to check next.
import { CircleCheck, CircleDashed, CircleX, Clock3 } from "lucide-react"
import { isRunning } from "./calls.ts"
import type { Call } from "./calls.ts"

export const reasons: Record<string, [name: string, next: string]> = {
  started: ["No result recorded", "Check the source before repeating a write."],
  access_denied: ["Access denied", "Compare the caller’s grant with the installed version."],
  invalid_input: ["Invalid input", "Compare the supplied fields with the tool’s help."],
  tool_changed: ["Tool changed", "The installed code differs from the approved version. Restart Voss after a build."],
  source_unavailable: ["Source unavailable", "Check the selected checkout or the upstream service."],
  invalid_result: ["Invalid result", "The response did not match the tool’s output."],
  revision_conflict: ["Revision conflict", "Another edit was saved first. Reopen the current revision."],
  snapshot_too_large: ["Source too large", "The source exceeded the size limit."],
  tool_unavailable: ["Tool unavailable", "Check the scope and the installed tools."],
  execution_failed: ["Execution failed", "Check the tool’s implementation and its source."],
}
export const reason = (outcome: string) => reasons[outcome]?.[0] ?? outcome.replaceAll("_", " ")
export const operation = (name: string) => name || "Unknown tool"
export const caller = (call: Call) => call.Interface + (call.Interface === "cli" ? "" : " · " + call.Caller)

export function outcome(call: Call, now: number) {
  if (isRunning(call, now)) return { label: "Running", icon: CircleDashed }
  if (call.Outcome === "completed") return { label: "Completed", icon: CircleCheck }
  if (call.Outcome === "cancelled") return { label: "Cancelled by the caller", icon: CircleDashed }
  return { label: reason(call.Outcome), icon: call.Outcome === "started" ? Clock3 : CircleX }
}
