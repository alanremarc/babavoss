// The header of the open object: what it is, and its controls where no bar floats over the work.
import type { ReactNode } from "react"
import { FoldBar } from "../../ui/fold-bar.tsx"

/** `title` is the way back, the name and a detail. */
export function ContentBar(props: { title: ReactNode; toolbar?: ReactNode; actions?: ReactNode; refresh?: ReactNode }) {
  return (
    <div className="mx-1.5 flex h-10 min-w-0 flex-1">
      <FoldBar {...props} />
    </div>
  )
}
