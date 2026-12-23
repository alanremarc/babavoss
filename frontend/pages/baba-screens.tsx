// The screens of the babas of this tab, stacked and kept loaded, so moving between them is instant

import { cn } from "babavoss/ui"
import { babaName } from "../core/babas.ts"
import { useStudio } from "../tab/context.ts"

export function BabaScreens({ activeId }: { /** The baba in view. */ readonly activeId: string | null }) {
  const { babas, frameLoaded, readyIds, resolvedDark, screenIds } = useStudio()

  return (
    <>
      {/* Shown only when the address led straight to a baba whose screen is not ready yet */}
      {activeId && !readyIds.has(activeId) && (
        <div
          aria-busy="true"
          className="absolute inset-0 z-[15] flex items-center justify-center bg-background"
        >
          <div className="baba-shimmer h-1.5 w-32 rounded-full bg-foreground/[0.06]" />
        </div>
      )}

      {screenIds.map((pid) => {
        const baba = babas.find((p) => p.babaId === pid)
        const visible = activeId === pid && readyIds.has(pid)

        if (!baba) {
          return null
        }

        return (
          <section
            key={pid}
            role="tabpanel"
            aria-hidden={!visible || undefined}
            inert={!visible || undefined}
            className={cn(
              "absolute inset-0 flex min-h-0 flex-col bg-background",
              visible ? "z-20 opacity-100" : "pointer-events-none z-0 opacity-0",
            )}
          >
            <iframe
              title={babaName(baba)}
              data-baba-frame={pid}
              src={baba.url}
              style={{ colorScheme: resolvedDark ? "dark" : "light" }}
              onLoad={() => frameLoaded(pid)}
              className="block h-full w-full flex-1 border-0 bg-background"
            />
          </section>
        )
      })}
    </>
  )
}
