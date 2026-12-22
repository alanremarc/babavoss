// A titled part of a page in Studio, on the same grid as its rows

import type { ReactNode } from "react"

export function Heading({ title, count, children }: { readonly title: string; readonly count?: number; readonly children?: ReactNode }) {
  return (
    <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 px-2">
      <h2 className="text-meta font-semibold text-muted-foreground">{title}</h2>
      {count !== undefined && <span className="text-meta text-subtle-foreground tabular-nums">{count}</span>}
      {children && <div className="ml-auto flex items-center gap-1.5">{children}</div>}
    </div>
  )
}
