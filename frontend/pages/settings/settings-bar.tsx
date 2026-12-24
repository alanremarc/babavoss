// The file settings are kept in, clearing all of them, and showing only what the person set

import { RotateCcwIcon } from "lucide-react"
import { cn } from "babavoss/ui"

export function SettingsBar({
  file,
  anySet,
  onlySet,
  onReset,
  onOnlySet,
}: {
  readonly file: string
  readonly anySet: boolean
  readonly onlySet: boolean
  readonly onReset: () => void
  readonly onOnlySet: (only: boolean) => void
}) {
  return (
    <div className="h-7 shrink-0 border-b border-border-subtle bg-background">
      <div className="mx-auto flex h-full w-full max-w-2xl items-center justify-between gap-4 px-5">
        <span className="truncate font-mono text-badge text-subtle-foreground">{file}</span>

        <div className="flex shrink-0 items-center gap-3">
          {anySet && (
            <button
              type="button"
              title="Put every setting back to its default"
              onClick={onReset}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-meta text-muted-foreground transition-colors hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcwIcon className="size-3" aria-hidden />
              <span>Reset</span>
            </button>
          )}
          {(anySet || onlySet) && (
            <button
              type="button"
              aria-pressed={onlySet}
              onClick={() => onOnlySet(!onlySet)}
              className={cn(
                "inline-flex shrink-0 cursor-pointer items-center rounded-sm px-1.5 py-0.5 text-meta transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                onlySet
                  ? "bg-primary/12 text-primary"
                  : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
              )}
            >
              <span className="inline-grid">
                <span className={cn("col-start-1 row-start-1", onlySet ? "font-medium" : "font-normal")}>Modified</span>
                <span aria-hidden className="invisible col-start-1 row-start-1 font-medium">
                  Modified
                </span>
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
