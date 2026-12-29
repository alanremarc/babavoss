// Table primitive: shadcn's table in the shared density, with rows that can open their object

import * as React from "react"
import { cn } from "./cn.ts"

/** Many objects compared by the same few facts. */
function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <table
      data-slot="table"
      className={cn("w-full table-fixed border-separate border-spacing-0 text-left text-sm", className)}
      {...props}
    />
  )
}
function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "group/row h-9 pointer-coarse:h-11 [&>td:first-child]:rounded-l-md [&>td:last-child]:rounded-r-md",
        props.onClick && "cursor-pointer hover:[&>td]:bg-muted data-selected:[&>td]:bg-accent",
        className
      )}
      {...props}
    />
  )
}
function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn("h-8 truncate px-2.5 text-xs font-medium text-subtle-foreground", className)}
      {...props}
    />
  )
}
function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return <td data-slot="table-cell" className={cn("truncate px-2.5", className)} {...props} />
}

export { Table, TableCell, TableHead, TableRow }
