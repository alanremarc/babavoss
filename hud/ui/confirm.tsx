// The question before something that costs, cannot be undone or reaches other people, and the work that it starts.
import { useRef, useState } from "react"
import type { ReactNode } from "react"
import { Popover as PopoverPrimitive } from "radix-ui"
import { Button } from "./button.tsx"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog.tsx"
import { Text } from "./layout.tsx"
import { PopoverContent } from "./popover.tsx"

export interface Question {
  /** The name of the action with a question mark, unless it says something else. */
  title?: string
  detail?: ReactNode
}
// Quick work changes nothing in the look of the button.
export const working = "aria-busy:opacity-50 aria-busy:[transition:opacity_0s_300ms]"

/** One piece of work at a time, and what it was refused with. */
export function useWork() {
  const [refused, setRefused] = useState("")
  const [busy, setBusy] = useState(false)
  // A second click can come before the first one is drawn.
  const running = useRef(false)
  /** Says whether it was done. */
  async function start(work: () => unknown) {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setRefused("")
    try {
      await work()
      return true
    } catch (error) {
      setRefused(error instanceof Error ? error.message : String(error))
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { busy, refused, start, clear: () => setRefused("") }
}

/** Asks, and stays open while the work runs and when it is refused. */
export function Confirm({
  open,
  onOpen,
  question,
  go,
  work,
  run,
  children,
}: {
  open: boolean
  onOpen: (open: boolean) => void
  question: Question & { title: string }
  /** What the button says that starts it. */
  go: ReactNode
  work: ReturnType<typeof useWork>
  run: () => unknown
  /** What the question belongs to. */
  children?: ReactNode
}) {
  function ask(next: boolean) {
    work.clear()
    onOpen(next)
  }
  return (
    <Dialog open={open} onOpenChange={ask}>
      {children}
      <DialogContent {...(!question.detail && { "aria-describedby": undefined })}>
        <DialogTitle>{question.title}</DialogTitle>
        {question.detail && <DialogDescription>{question.detail}</DialogDescription>}
        <Refusal work={work} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => ask(false)}>
            Cancel
          </Button>
          <Button
            aria-busy={work.busy || undefined}
            className={working}
            onClick={() => void work.start(run).then((done) => done && onOpen(false))}
          >
            {go}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
export function Refusal({ work: { refused } }: { work: ReturnType<typeof useWork> }) {
  return (
    refused && (
      <Text role="alert" tone="danger">
        {refused}
      </Text>
    )
  )
}
/** Shows a refusal beside the control that was refused. */
export function Refused({
  work,
  quiet,
  children,
}: {
  work: ReturnType<typeof useWork>
  quiet?: boolean
  children: ReactNode
}) {
  return (
    <PopoverPrimitive.Root open={!!work.refused && !quiet} onOpenChange={work.clear}>
      <PopoverPrimitive.Anchor asChild>{children}</PopoverPrimitive.Anchor>
      <PopoverContent
        className="w-fit max-w-72 px-3 py-2"
        collisionPadding={8}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <Refusal work={work} />
      </PopoverContent>
    </PopoverPrimitive.Root>
  )
}
