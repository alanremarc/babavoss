// The frame of a full page such as audit or settings, below the strip

import type { ReactNode } from "react"

export function PageShell({ children }: { readonly children: ReactNode }) {
  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-6">{children}</div>
    </main>
  )
}
