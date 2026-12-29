// Dialog that gives a session another name, which is also its address

import { useState } from "react"
import type { SessionSummary } from "../contracts/index.ts"
import { Button } from "../ui/button.tsx"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog.tsx"
import { Input } from "../ui/input.tsx"
import { useHud } from "./context.ts"
import { focusScreen } from "./screen-frame.tsx"

export function RenameDialog({ session, onClose }: { readonly session: SessionSummary; readonly onClose: () => void }) {
  const { actions } = useHud()
  const [name, setName] = useState(session.name)
  const [isSaving, setIsSaving] = useState(false)
  const next = name.trim()

  const save = async () => {
    if (next === session.name) return onClose()
    setIsSaving(true)
    if (await actions.rename(session, next)) onClose()
    else setIsSaving(false)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          focusScreen()
        }}
      >
        <DialogHeader>
          <DialogTitle>Rename {session.name}</DialogTitle>
          <DialogDescription>
            Lowercase letters and digits, with single hyphens between words. The address changes with it.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <Input
            autoFocus
            aria-label="Name"
            value={name}
            maxLength={63}
            autoComplete="off"
            spellCheck={false}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" disabled={!next || isSaving}>
            Rename
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
