// A button for work that takes a moment, can be refused, and sometimes needs a question first.
import { useRef, useState } from "react"
import type { ReactNode } from "react"
import { Popover as PopoverPrimitive } from "radix-ui"
import { Button } from "./button.tsx"
import type { ButtonProps } from "./button.tsx"
import { cn } from "./cn.ts"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog.tsx"
import { Text } from "./layout.tsx"
import { PopoverContent } from "./popover.tsx"

export type ActionProps = Omit<ButtonProps, "onClick" | "asChild"> & {
  /** Asks first. For what costs money, cannot be undone or reaches other people. */
  confirm?: { title: string; detail?: ReactNode }
} & (
    | { run: () => Promise<unknown>; accept?: undefined }
    /** With `accept`, such as `video/*`, the person chooses a file of this computer first, and `run` gets it. */
    | { run: (file: File) => Promise<unknown>; accept: string }
  )

/** Runs a tool on a click. It ignores a second click until the first is done, and shows the message of an error beside itself. */
export function Action({ run, accept, confirm, className, children, ...rest }: ActionProps) {
  const [asked, setAsked] = useState(false)
  const [refused, setRefused] = useState("")
  const [busy, setBusy] = useState(false)
  // A second click can come before the first one is drawn.
  const running = useRef(false)
  const chooser = useRef<HTMLInputElement>(null)
  const file = useRef<File>(undefined)
  async function start() {
    if (running.current) return
    running.current = true
    setBusy(true)
    setRefused("")
    try {
      await run(file.current!)
      setAsked(false)
    } catch (error) {
      setRefused(error instanceof Error ? error.message : String(error))
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  function ask(open: boolean) {
    setRefused("")
    setAsked(open)
  }
  // Quick work changes nothing in the look of the button.
  const working = "aria-busy:opacity-50 aria-busy:[transition:opacity_0s_300ms]"
  const said = refused && (
    <Text role="alert" tone="danger">
      {refused}
    </Text>
  )
  const go = () => (confirm ? ask(true) : void start())
  const button = (
    <Button
      {...rest}
      aria-busy={busy || undefined}
      className={cn(working, className)}
      onClick={() => (accept === undefined ? go() : chooser.current!.click())}
    >
      {children}
    </Button>
  )
  const choice = accept !== undefined && (
    <input
      ref={chooser}
      type="file"
      accept={accept}
      hidden
      onChange={(e) => {
        file.current = e.target.files?.[0]
        // The same file can be chosen again.
        e.target.value = ""
        if (file.current) go()
      }}
    />
  )
  if (!confirm)
    return (
      <PopoverPrimitive.Root open={!!refused} onOpenChange={() => setRefused("")}>
        <PopoverPrimitive.Anchor asChild>
          <span className="inline-flex">
            {button}
            {choice}
          </span>
        </PopoverPrimitive.Anchor>
        <PopoverContent
          className="w-fit max-w-72 px-3 py-2"
          collisionPadding={8}
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {said}
        </PopoverContent>
      </PopoverPrimitive.Root>
    )
  return (
    <Dialog open={asked} onOpenChange={ask}>
      {button}
      {choice}
      <DialogContent {...(!confirm.detail && { "aria-describedby": undefined })}>
        <DialogTitle>{confirm.title}</DialogTitle>
        {confirm.detail && <DialogDescription>{confirm.detail}</DialogDescription>}
        {said}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => ask(false)}>
            Cancel
          </Button>
          <Button aria-busy={busy || undefined} className={working} onClick={() => void start()}>
            {rest.hint && rest.size?.startsWith("icon") ? rest.hint : children}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
