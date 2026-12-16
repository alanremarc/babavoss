// Pure confirmation dialog queue state for surface pages and the Host.
export type ConfirmOptions = {
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
}

export type ModalEntry = {
  id: number
  options: ConfirmOptions
  resolve: (confirmed: boolean) => void
}

/** Appends a confirmation request to the queue. */
export function enqueueModal(queue: readonly ModalEntry[], entry: ModalEntry): ModalEntry[] {
  return [...queue, entry]
}

/** Resolves and removes the active (front) confirmation dialog from the queue. */
export function settleFrontModal(queue: readonly ModalEntry[], confirmed: boolean): ModalEntry[] {
  const [front, ...rest] = queue

  if (!front) return []
  front.resolve(confirmed)

  return rest
}
