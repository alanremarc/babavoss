// The header of the open object: what it is, and its controls where no bar floats over the work.
import type { ReactNode } from "react"
import { FoldBar } from "../../ui/fold-bar.tsx"

/** `title` is the way back, the name and a detail. */
export function ContentBar(props: { title: ReactNode; toolbar?: ReactNode; actions?: ReactNode; refresh?: ReactNode }) {
  return (
    // Its line is as high as the one over the side, so its controls keep one size, also on a touch screen.
    <div className="mx-1.5 flex h-10 min-w-0 flex-1 [--tool:1.75rem] [--toolbar:2.5rem]">
      <FoldBar {...props} />
    </div>
  )
}
