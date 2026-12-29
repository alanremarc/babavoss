// Dialog in use
import { useState } from "react"
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from "voss"

export default function Discard() {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Discard cut
      </Button>
      <DialogContent>
        <DialogTitle>Discard the rough cut?</DialogTitle>
        <DialogDescription>The takes stay. The order of the shots is lost.</DialogDescription>
        <Button onClick={() => setOpen(false)}>Discard</Button>
      </DialogContent>
    </Dialog>
  )
}
