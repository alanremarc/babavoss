// Inline Take-Control confirm banner shown over content when the person acts on an agent-owned tab.
import { useEffect } from "react"
import { HandIcon } from "lucide-react"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../../kit/components/alert"
import { Button } from "../../kit/components/button"

/** Inline Take-Control confirm banner shown over the content when the person acts on an agent-owned tab. */
export function TakeControlPrompt({
  label,
  edits,
  onConfirm,
  onCancel,
}: {
  label: string
  edits: number
  onConfirm: () => void
  onCancel: () => void
}) {
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        onCancel()
      }
    }

    window.addEventListener("keydown", press)

    return () => window.removeEventListener("keydown", press)
  }, [onCancel])

  return (
    <Alert className="flex w-auto items-center gap-2 shadow-md">
      <HandIcon className="size-4 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <AlertTitle>Agent is editing {label}</AlertTitle>
        <AlertDescription>
          {edits > 0 ? `${edits} ${edits === 1 ? "edit" : "edits"} in this turn. ` : ""}Take control to apply your change?
        </AlertDescription>
      </div>
      <AlertAction className="static flex shrink-0 gap-1.5">
        <Button size="sm" autoFocus onClick={onConfirm}>
          Take control
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Keep watching
        </Button>
      </AlertAction>
    </Alert>
  )
}
