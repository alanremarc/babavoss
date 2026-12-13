// Confirmation dialog host rendered at the page root (standalone surface or Host) so confirmations escape clipping.
import { Button } from "../kit/components/button.tsx"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../kit/components/dialog.tsx"
import type { ModalEntry } from "./modals.ts"

export function ShellModals({ active, onResolve }: { active: ModalEntry | undefined; onResolve: (confirmed: boolean) => void }) {
  if (!active) return null

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onResolve(false)
      }}
    >
      <DialogContent data-slot="shell-modal" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{active.options.title}</DialogTitle>
          {active.options.description && <DialogDescription>{active.options.description}</DialogDescription>}
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onResolve(false)}>
            {active.options.cancelLabel ?? "Cancel"}
          </Button>
          <Button variant={active.options.destructive ? "destructive" : "default"} onClick={() => onResolve(true)}>
            {active.options.confirmLabel ?? "Confirm"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
