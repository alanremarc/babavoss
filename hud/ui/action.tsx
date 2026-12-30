// A button for work that takes a moment, can be refused, and sometimes needs a question first.
import { useRef, useState } from "react"
import { Popover as PopoverPrimitive } from "radix-ui"
import { Button } from "./button.tsx"
import type { ButtonProps } from "./button.tsx"
import { cn } from "./cn.ts"
import { Confirm, Refusal, useWork, working } from "./confirm.tsx"
import type { Question } from "./confirm.tsx"
import { PopoverContent } from "./popover.tsx"

export type ActionProps = Omit<ButtonProps, "onClick" | "asChild"> & {
  /** Asks first. For what costs money, cannot be undone or reaches other people. */
  confirm?: Question
} & (
    | { run: () => Promise<unknown>; accept?: undefined }
    /** With `accept`, such as `video/*`, the person chooses a file of this computer first, and `run` gets it. */
    | { run: (file: File) => Promise<unknown>; accept: string }
  )

/** Runs a tool on a click. It ignores a second click until the first is done, and shows the message of an error beside itself. */
export function Action({ run, accept, confirm, className, children, ...rest }: ActionProps) {
  const [asked, setAsked] = useState(false)
  const work = useWork()
  const chooser = useRef<HTMLInputElement>(null)
  const file = useRef<File>(undefined)
  const start = () => run(file.current!)
  const go = () => (confirm ? setAsked(true) : void work.start(start))
  const button = (
    <Button
      {...rest}
      aria-busy={work.busy || undefined}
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
  if (confirm)
    return (
      <Confirm
        open={asked}
        onOpen={setAsked}
        question={confirm}
        go={rest.hint && rest.size?.startsWith("icon") ? rest.hint : children}
        work={work}
        run={start}
      >
        {button}
        {choice}
      </Confirm>
    )
  return (
    <PopoverPrimitive.Root open={!!work.refused} onOpenChange={work.clear}>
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
        <Refusal work={work} />
      </PopoverContent>
    </PopoverPrimitive.Root>
  )
}
