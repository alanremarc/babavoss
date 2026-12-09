// Shell-owned modal host rendered once at the Shell root so confirmations and dialogs escape iframe clipping and
// pause shell keyboard shortcuts while open.
import { Button } from "../../kit/components/button.tsx"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../kit/components/dialog.tsx"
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
      <DialogContent data-slot="shell-modal" showCloseButton={active.kind === "custom"}>
        {active.kind === "confirm" ? (
          <>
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
          </>
        ) : (
          <>
            {(active.options.title || active.options.description) && (
              <DialogHeader>
                {active.options.title && <DialogTitle>{active.options.title}</DialogTitle>}
                {active.options.description && <DialogDescription>{active.options.description}</DialogDescription>}
              </DialogHeader>
            )}
            {active.options.render(() => onResolve(false))}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
