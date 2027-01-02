// What an agenda shows of itself: the phase being worked on opens, the others say how far they are.
import { allSteps } from "./model.ts"
import type { Step, StepState } from "./model.ts"

type Shown = { step: Step & { count?: string }; steps: Step[] }
const over = (s: Step) => s.state === "done" || s.state === "dropped"

function stateOf(steps: Step[]): StepState | undefined {
  if (steps.length && steps.every(over)) return steps.some((s) => s.state === "done") ? "done" : "dropped"
  if (steps.some((s) => s.state === "now")) return "now"
  return steps.some((s) => s.state === "blocked") ? "blocked" : undefined
}

export function shownSteps(agenda: Step[], all = false): Shown[] {
  return agenda.map((step) => {
    if (!step.steps) return { step, steps: [] }
    const steps = step.steps
    const state = stateOf(steps)
    const count = steps.filter(over).length + "/" + steps.length
    return { step: { ...step, state, count }, steps: all || state === "now" || state === "blocked" ? steps : [] }
  })
}

/** Every step that is work itself, in order. */
export const work = (agenda: Step[]) => allSteps(agenda).filter((s) => !s.steps)
