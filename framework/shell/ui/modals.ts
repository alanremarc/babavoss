// Pure shell modal queue state: supports shell-owned confirmations (`confirm()`) and custom modal dialogs (`modal()`).
import type { ReactNode } from "react"

export type ConfirmOptions = {
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
}

export type CustomModalOptions = {
  title?: string
  description?: string
  render: (close: () => void) => ReactNode
  onClose?: () => void
}

export type ModalEntry =
  | { kind: "confirm"; id: number; options: ConfirmOptions; resolve: (confirmed: boolean) => void }
  | { kind: "custom"; id: number; options: CustomModalOptions }

/** Appends a modal request to the shell's modal queue. */
export function enqueueModal(queue: readonly ModalEntry[], entry: ModalEntry): ModalEntry[] {
  return [...queue, entry]
}

/** Resolves and removes the active (front) modal from the queue. */
export function settleFrontModal(queue: readonly ModalEntry[], confirmed: boolean): ModalEntry[] {
  const [front, ...rest] = queue

  if (!front) return []
  if (front.kind === "confirm") front.resolve(confirmed)
  else front.options.onClose?.()

  return rest
}
