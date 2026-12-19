// shadcn/ui Chart primitives wrapping Recharts v3 with OKLCH CSS variables and Instrument hairline styling

import * as React from "react"
import * as RechartsPrimitive from "recharts"
import { cn } from "../cn.ts"

const THEMES = { light: "", dark: ".dark" } as const

export type ChartConfig = Readonly<
  Record<
    string,
    {
      readonly label?: React.ReactNode
      readonly icon?: React.ComponentType
    } & (
      | { readonly color?: string; readonly theme?: never }
      | { readonly color?: never; readonly theme: Readonly<Record<keyof typeof THEMES, string>> }
    )
  >
>

type ChartContextProps = {
  readonly config: ChartConfig
}

const ChartContext = React.createContext<ChartContextProps | null>(null)

function useChart(): ChartContextProps {
  const context = React.useContext(ChartContext)

  if (!context) {
    throw new Error("useChart must be used within a <ChartContainer />")
  }

  return context
}

export function ChartStyle({ id, config }: { readonly id: string; readonly config: ChartConfig }) {
  const colorConfig = Object.entries(config).filter(([, item]) => item.theme || item.color)

  if (!colorConfig.length) {
    return null
  }

  const css = Object.entries(THEMES)
    .map(([theme, prefix]) => {
      const decls = colorConfig
        .map(([key, itemConfig]) => {
          const themeColor = itemConfig.theme?.[theme as keyof typeof THEMES]
          const color = themeColor ?? itemConfig.color

          return color ? `  --color-${key}: ${color};` : null
        })
        .filter((line): line is string => line !== null)
        .join("\n")

      return `${prefix} [data-chart=${id}] {\n${decls}\n}`
    })
    .join("\n")

  return <style dangerouslySetInnerHTML={{ __html: css }} />
}

export function ChartContainer({
  id,
  className,
  children,
  config,
  ...props
}: React.ComponentProps<"div"> & {
  readonly config: ChartConfig
  readonly children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"]
}) {
  const uniqueId = React.useId()
  const chartId = `chart-${id ?? uniqueId.replace(/:/g, "")}`

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot="chart"
        data-chart={chartId}
        className={cn(
          "flex aspect-auto justify-center text-badge [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border-subtle [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-dot[stroke='#fff']]:stroke-transparent [&_.recharts-layer]:outline-none [&_.recharts-polar-grid_[stroke='#ccc']]:stroke-border-subtle [&_.recharts-radial-bar-background-sector]:fill-foreground/[0.06] [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-foreground/[0.04] [&_.recharts-reference-line_[stroke='#ccc']]:stroke-border [&_.recharts-sector]:outline-none [&_.recharts-surface]:outline-none",
          className,
        )}
        {...props}
      >
        <ChartStyle id={chartId} config={config} />
        <RechartsPrimitive.ResponsiveContainer width="100%" height="100%">
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  )
}

export const ChartTooltip = RechartsPrimitive.Tooltip
export const ChartLegend = RechartsPrimitive.Legend

export interface ChartPayloadItem {
  readonly name?: string | number
  readonly dataKey?: string | number | ((obj: unknown) => unknown)
  readonly value?: number | string | readonly (number | string)[]
  readonly color?: string
  readonly fill?: string
  readonly payload?: Readonly<Record<string, unknown>>
}

function getPayloadConfigFromPayload(
  config: ChartConfig,
  item: ChartPayloadItem,
  key: string,
) {
  const rawPayload = item.payload

  let configLabelKey = key
  if (rawPayload && typeof rawPayload[key] === "string") {
    configLabelKey = rawPayload[key]
  } else if (typeof item.dataKey === "string" && item.dataKey in config) {
    configLabelKey = item.dataKey
  }

  return config[configLabelKey] ?? config[key]
}

export function ChartTooltipContent({
  active,
  payload,
  className,
  indicator = "dot",
  hideLabel = false,
  hideIndicator = false,
  label,
  labelFormatter,
  valueFormatter,
  labelClassName,
  nameKey,
  labelKey,
}: {
  readonly active?: boolean
  readonly payload?: readonly ChartPayloadItem[]
  readonly className?: string
  readonly indicator?: "line" | "dot" | "dashed"
  readonly hideLabel?: boolean
  readonly hideIndicator?: boolean
  readonly label?: React.ReactNode
  readonly labelFormatter?: (value: React.ReactNode, payload: readonly ChartPayloadItem[]) => React.ReactNode
  readonly valueFormatter?: (value: number | string, name: string, item: ChartPayloadItem) => React.ReactNode
  readonly labelClassName?: string
  readonly nameKey?: string
  readonly labelKey?: string
}) {
  const { config } = useChart()

  if (!active || !payload?.length) {
    return null
  }

  const first = payload[0]
  const resolvedLabel = (() => {
    if (hideLabel || !first) {
      return null
    }
    const key = labelKey ?? (typeof first.dataKey === "string" ? first.dataKey : typeof first.name === "string" ? first.name : "value")
    const itemConfig = getPayloadConfigFromPayload(config, first, key)
    const value = !labelKey && typeof label === "string" ? (config[label]?.label ?? label) : (itemConfig?.label ?? label)

    if (labelFormatter) {
      return <div className={cn("font-medium text-foreground", labelClassName)}>{labelFormatter(value, payload)}</div>
    }
    if (!value) {
      return null
    }

    return <div className={cn("font-medium text-foreground", labelClassName)}>{value}</div>
  })()

  return (
    <div
      className={cn(
        "grid min-w-36 items-start gap-1.5 rounded-md border border-border bg-popover px-2.5 py-1.5 text-meta text-popover-foreground shadow-popover",
        className,
      )}
    >
      {resolvedLabel}
      <div className="grid gap-1">
        {payload.map((item, index) => {
          const key =
            nameKey ??
            (typeof item.name === "string"
              ? item.name
              : typeof item.dataKey === "string"
                ? item.dataKey
                : "value")
          const itemConfig = getPayloadConfigFromPayload(config, item, key)
          const rawFill = typeof item.payload?.fill === "string" ? item.payload.fill : undefined
          const indicatorColor = rawFill ?? item.color ?? item.fill ?? "var(--chart-1)"
          const rawVal = item.value
          const displayVal = Array.isArray(rawVal)
            ? rawVal.join("–")
            : rawVal !== undefined
              ? valueFormatter && (typeof rawVal === "string" || typeof rawVal === "number")
                ? valueFormatter(rawVal, String(item.name ?? key), item)
                : typeof rawVal === "number"
                  ? rawVal.toLocaleString()
                  : String(rawVal)
              : "—"

          return (
            <div key={`${key}-${index}`} className="flex w-full items-center justify-between gap-3 leading-none">
              <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                {!hideIndicator && (
                  <span
                    aria-hidden
                    className={cn(
                      "shrink-0 rounded-[2px]",
                      indicator === "dot" && "size-2 rounded-full",
                      indicator === "line" && "h-2.5 w-0.5",
                      indicator === "dashed" && "h-0 w-2.5 border border-dashed bg-transparent",
                    )}
                    style={{
                      backgroundColor: indicator === "dashed" ? undefined : indicatorColor,
                      borderColor: indicatorColor,
                    }}
                  />
                )}
                <span className="truncate">{itemConfig?.label ?? item.name ?? key}</span>
              </div>
              <span className="shrink-0 font-mono font-medium text-foreground tabular-nums">{displayVal}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function ChartLegendContent({
  className,
  hideIcon = false,
  payload,
  nameKey,
}: {
  readonly className?: string
  readonly hideIcon?: boolean
  readonly payload?: readonly ChartPayloadItem[]
  readonly nameKey?: string
}) {
  const { config } = useChart()

  if (!payload?.length) {
    return null
  }

  return (
    <div className={cn("flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-2 text-badge text-muted-foreground", className)}>
      {payload.map((item, idx) => {
        const key = nameKey ?? (typeof item.dataKey === "string" ? item.dataKey : "value")
        const itemConfig = getPayloadConfigFromPayload(config, item, key)
        const swatch = item.color ?? item.fill ?? "var(--chart-1)"

        return (
          <div key={`${key}-${idx}`} className="flex items-center gap-1.5">
            {itemConfig?.icon && !hideIcon ? (
              <itemConfig.icon />
            ) : !hideIcon ? (
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-[2px]"
                style={{ backgroundColor: swatch }}
              />
            ) : null}
            <span>{itemConfig?.label ?? item.name ?? key}</span>
          </div>
        )
      })}
    </div>
  )
}
