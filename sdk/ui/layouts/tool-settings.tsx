// The settings sheet of a tool and its rows: which values the person set, and the way back to the defaults

import { createContext, useContext, useMemo, useState, type ReactNode } from "react"
import { RotateCcwIcon, SlidersHorizontalIcon } from "lucide-react"
import type { ToolSettingsSnapshot } from "../../contracts/index.ts"
import { cn } from "../cn.ts"
import { PropertyRow } from "../components/property-row.tsx"

interface ToolSettingsCtxValue {
  readonly snapshot: ToolSettingsSnapshot | null
  readonly defaults: Readonly<Record<string, unknown>>
  readonly onlyModified: boolean
  readonly onResetKey: (key: string) => void
}

const ToolSettingsContext = createContext<ToolSettingsCtxValue | null>(null)

function setValueOf(snapshot: ToolSettingsSnapshot | null, key: string): unknown {
  return snapshot?.set[key] ?? undefined
}

export interface ToolSettingsSheetProps {
  readonly title?: string
  readonly description?: string
  readonly snapshot: ToolSettingsSnapshot | null
  readonly defaults: Readonly<Record<string, unknown>>
  /** Drops these keys, or all of them. */
  readonly onReset: (keys?: readonly string[]) => void | Promise<unknown>
  readonly children: ReactNode
}

/** The sheet for a tool's registered Settings view: its file, a reset, and a filter for what the person set. */
export function ToolSettingsSheet({ title, description, snapshot, defaults, onReset, children }: ToolSettingsSheetProps) {
  const [onlyModified, setOnlyModified] = useState(false)
  const isAnySet = Object.keys(defaults).some((key) => setValueOf(snapshot, key) !== undefined)

  const ctxValue = useMemo<ToolSettingsCtxValue>(
    () => ({
      snapshot,
      defaults,
      onlyModified,
      onResetKey: (key) => {
        void onReset([key])
      },
    }),
    [snapshot, defaults, onlyModified, onReset],
  )

  return (
    <ToolSettingsContext.Provider value={ctxValue}>
      <div style={{ scrollbarGutter: "stable" }} className="flex h-dvh min-h-0 flex-1 flex-col overflow-y-auto bg-background">
        <div className="sticky top-0 z-10 border-b border-border-subtle bg-background/95 backdrop-blur-sm">
          <div className="mx-auto flex h-10 w-full max-w-2xl items-center justify-between gap-3 px-6">
            <span className="truncate font-mono text-badge text-muted-foreground">{snapshot?.file}</span>

            <div className="flex shrink-0 items-center gap-1.5">
              {isAnySet && (
                <button
                  type="button"
                  onClick={() => void onReset()}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RotateCcwIcon className="size-3" aria-hidden />
                  <span>Reset</span>
                </button>
              )}
              <button
                type="button"
                aria-pressed={onlyModified}
                onClick={() => setOnlyModified((v) => !v)}
                className={cn(
                  "inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-meta transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  onlyModified
                    ? "bg-foreground/[0.09] text-foreground"
                    : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                )}
              >
                <SlidersHorizontalIcon className="size-3" aria-hidden />
                <span>Modified</span>
              </button>
            </div>
          </div>
        </div>

        <div className="@container mx-auto flex w-full max-w-2xl flex-col gap-5 px-6 py-6">
          {(title || description) && (
            <header className="flex flex-col gap-1">
              {title && <h1 className="text-heading font-semibold text-foreground">{title}</h1>}
              {description && <p className="text-meta text-muted-foreground">{description}</p>}
            </header>
          )}
          <div className="flex flex-col divide-y divide-border-subtle">{children}</div>
        </div>
      </div>
    </ToolSettingsContext.Provider>
  )
}

export interface ToolSettingRowProps {
  readonly settingKey: string
  readonly label: string
  readonly description?: string
  readonly children: (value: unknown) => ReactNode
}

/** One setting inside `ToolSettingsSheet`: its value, whether the person set it, and its reset. */
export function ToolSettingRow({ settingKey, label, description, children }: ToolSettingRowProps) {
  const ctx = useContext(ToolSettingsContext)
  if (!ctx) {
    throw new Error("ToolSettingRow must be rendered inside ToolSettingsSheet")
  }

  const setValue = setValueOf(ctx.snapshot, settingKey)
  const isSet = setValue !== undefined

  if (ctx.onlyModified && !isSet) {
    return null
  }

  return (
    <PropertyRow
      layout="sheet"
      label={label}
      note={description}
      state={isSet ? "overridden" : "default"}
      badge={
        isSet ? (
          <span className="inline-flex h-4.5 items-center rounded-full bg-primary/12 px-1.5 text-badge leading-none font-medium text-primary">
            Set
          </span>
        ) : undefined
      }
      onReset={isSet ? () => ctx.onResetKey(settingKey) : undefined}
      resetLabel={`Reset ${label}`}
    >
      {children(isSet ? setValue : ctx.defaults[settingKey])}
    </PropertyRow>
  )
}
