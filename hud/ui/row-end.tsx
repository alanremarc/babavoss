// The end of a row for an action: why it is off, or what it leads to and its key.
import { markOf } from "../core/consequence.ts"
import { cn } from "./cn.ts"
import { Key } from "./key.tsx"
import type { MenuAction } from "./menu.tsx"

export function RowEnd({ action: { disabled, consequence, shortcut } }: { action: MenuAction }) {
  if (typeof disabled === "string" && disabled) return <span className="shrink-0 pl-4 text-xs">{disabled}</span>
  const mark = markOf(consequence)
  return (
    <>
      {mark && (
        <span className={cn("shrink-0 pl-4 text-xs", !consequence!.destroys && !disabled && "text-warning")}>
          {mark}
        </span>
      )}
      {shortcut && <Key of={shortcut} className="shrink-0 pl-4 font-sans text-xs text-subtle-foreground" />}
    </>
  )
}
