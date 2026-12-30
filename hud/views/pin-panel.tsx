// Names a view and pins it, or changes the pin it has.
import { useState } from "react"
import { message } from "../core/failures.ts"
import type { View } from "../core/library.ts"
import { run } from "../adapters/player.ts"
import { Button } from "../ui/button.tsx"
import { Input } from "../ui/input.tsx"
import { Dialog, DialogTitle, DialogContent } from "../ui/dialog.tsx"
import { Mark } from "../ui/mark.tsx"

export type PinTarget = { view: View; title: string; original?: View }
export function PinPanel({
  target,
  close,
  refresh,
}: {
  target: PinTarget
  close: () => void
  refresh: () => Promise<void>
}) {
  const { view, title, original } = target
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(title)
  const [newPin, chooseNew] = useState(!original)
  async function save(op: "pin" | "unpin") {
    if (busy) return
    setBusy(true)
    try {
      await run(op, {
        url: view.url,
        title: op === "unpin" ? undefined : newPin ? name.trim() : original?.title,
        previous: newPin ? view.pin?.key : original?.url,
      })
      await refresh()
      close()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close()
      }}
    >
      <DialogContent id="pin-dialog" aria-describedby={undefined} className="gap-2">
        <DialogTitle>{view.pin ? "Edit pin" : original && !newPin ? "Update pin" : "Pin view"}</DialogTitle>
        <div className="flex items-center gap-2 text-muted-foreground" title={view.url}>
          {view.app && (
            <>
              <Mark id={view.app.id} />
              <span className="shrink-0">{view.app.title}</span>
              <span>/</span>
            </>
          )}
          <span className="truncate">{title}</span>
        </div>
        <form
          className="grid gap-2.5"
          onSubmit={(e) => {
            e.preventDefault()
            void save("pin")
          }}
        >
          {original && !newPin ? (
            <p className="text-base [overflow-wrap:anywhere]">
              Replace the view pinned as <strong>{original.title}</strong> with the current view?
            </p>
          ) : (
            <Input
              aria-label="View name"
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              onFocus={(e) => e.target.select()}
              required
              maxLength={200}
            />
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-1">
            {view.pin && (
              <Button variant="ghost" type="button" disabled={busy} onClick={() => save("unpin")}>
                Unpin
              </Button>
            )}
            {original && !newPin && (
              <Button variant="outline" type="button" disabled={busy} onClick={() => chooseNew(true)}>
                Pin as new
              </Button>
            )}
            <span className="flex-1" />
            <Button variant="ghost" type="button" id="cancel" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {view.pin ? "Rename" : newPin ? "Pin view" : "Update pin"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
