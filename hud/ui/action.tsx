// A button for work that takes a moment, can be refused, and sometimes needs a question first.
import { useRef, useState } from "react"
import { questionOf } from "../core/consequence.ts"
import { Button } from "./button.tsx"
import type { ButtonProps } from "./button.tsx"
import { cn } from "./cn.ts"
import { Confirm, Refused, useWork, working } from "./confirm.tsx"
import type { MenuAction } from "./menu.tsx"

export type ActionProps = Omit<ButtonProps, "onClick" | "asChild"> &
  Partial<Omit<MenuAction, "run">> &
  (
    | { run?: () => unknown; accept?: undefined }
    /** With `accept`, such as `video/*`, the person chooses a file of this computer first, and `run` gets it. */
    | { run: (file: File) => Promise<unknown>; accept: string }
  )

/**
 * Runs a tool on a click. It ignores a second click until the first is done, and shows the message of an error
 * beside itself. It also takes one of the actions of `useActions` as it is: `<Action {...replay} />`.
 */
export function Action({
  run,
  accept,
  confirm,
  consequence,
  label,
  checked,
  danger,
  divider: _divider,
  items: _items,
  className,
  children = label,
  ...rest
}: ActionProps) {
  const name = label ?? (typeof children === "string" ? children : (rest.hint ?? "Continue"))
  const question = questionOf(name, confirm, consequence)
  const [asked, setAsked] = useState(false)
  const work = useWork()
  const chooser = useRef<HTMLInputElement>(null)
  const file = useRef<File>(undefined)
  const start = () => run?.(file.current!)
  const go = () => (question ? setAsked(true) : void work.start(start))
  const button = (
    <Button
      pressed={checked}
      {...rest}
      aria-busy={work.busy || undefined}
      className={cn(working, danger && "text-destructive", className)}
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
  if (question)
    return (
      <Confirm
        open={asked}
        onOpen={setAsked}
        question={question}
        go={rest.hint && rest.size?.startsWith("icon") ? rest.hint : children}
        work={work}
        run={start}
      >
        {button}
        {choice}
      </Confirm>
    )
  return (
    <Refused work={work}>
      <span className="inline-flex">
        {button}
        {choice}
      </span>
    </Refused>
  )
}
