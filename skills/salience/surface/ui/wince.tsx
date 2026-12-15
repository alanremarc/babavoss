// Wince capture: the one `+` in the header, at any magnification inside a skill. A wince is one line of what felt off;
// where the lens stood when it was felt is offered as its context, so it is never typed.
import { useState, type KeyboardEvent } from "react"
import { PlusIcon } from "lucide-react"
import { Button, Input, Popover, PopoverContent, PopoverTrigger } from "babavoss/kit"
import { useTab } from "babavoss/ui"
import { paths } from "../src/zoom.ts"

export function WincePopover({ slug, context: lens }: { slug: string; context: string }) {
  const { call } = useTab()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [context, setContext] = useState(lens)

  const submit = async () => {
    const said = text.trim()

    if (!said) return

    const answer = await call(paths.skill(slug), "wince", { slug, text: said, ...(context.trim() ? { context: context.trim() } : {}) })

    if (answer.outcome === "written") {
      setText("")
      setOpen(false)
    }
  }

  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return
    event.preventDefault()
    void submit()
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setContext(lens)
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" tip="Log a wince">
          <PlusIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-2">
        <p className="text-meta text-muted-foreground">A wince is what felt off, in a line. It waits under Rethink until it is distilled into the skill.</p>
        <Input autoFocus value={text} placeholder="What felt off?" aria-label="What felt off" onChange={(e) => setText(e.target.value)} onKeyDown={onEnter} />
        <Input value={context} placeholder="Where (optional)" aria-label="Where it was felt" onChange={(e) => setContext(e.target.value)} onKeyDown={onEnter} />
        <Button size="sm" className="self-end" disabled={!text.trim()} onClick={() => void submit()}>
          Log wince
        </Button>
      </PopoverContent>
    </Popover>
  )
}
