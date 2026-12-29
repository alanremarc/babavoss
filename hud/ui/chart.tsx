// Chart primitive: shadcn's container and tooltip over Recharts, on the shared theme

import * as React from "react"
import { ResponsiveContainer, Tooltip } from "recharts"
import type { TooltipContentProps } from "recharts"
import { cn } from "./cn.ts"

export type ChartConfig = Record<string, { label?: React.ReactNode; color?: string }>

const ChartContext = React.createContext<ChartConfig>({})

function ChartContainer({
  config,
  className,
  children,
  style,
  ...props
}: React.ComponentProps<"div"> & {
  config: ChartConfig
  children: React.ComponentProps<typeof ResponsiveContainer>["children"]
}) {
  const colors = Object.fromEntries(
    Object.entries(config).flatMap(([key, { color }]) => (color ? [["--color-" + key, color]] : []))
  )
  return (
    <ChartContext.Provider value={config}>
      <div
        data-slot="chart"
        style={{ ...colors, ...style }}
        className={cn(
          "text-xs [&_.recharts-cartesian-axis-tick_text]:fill-subtle-foreground [&_.recharts-cartesian-grid_line]:stroke-border-subtle [&_.recharts-layer]:outline-none [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-tooltip-cursor]:stroke-none [&_.recharts-surface]:outline-none",
          className
        )}
        {...props}
      >
        <ResponsiveContainer initialDimension={{ width: 640, height: 176 }}>{children}</ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  )
}

const ChartTooltip = Tooltip

/** Rows come from the payload in the order of the config, so a stack reads the same everywhere. */
function ChartTooltipContent({
  active,
  payload,
  label,
  title,
  rows,
}: Partial<TooltipContentProps<number, string>> & {
  title?: (label: string) => React.ReactNode
  /** Replaces the rows with facts read from the hovered datum. */
  rows?: (datum: never) => [name: React.ReactNode, value: React.ReactNode][]
}) {
  const config = React.useContext(ChartContext)
  if (!active || !payload?.length) return null
  const facts = rows
    ? rows(payload[0]!.payload as never)
    : payload.map((item): [React.ReactNode, React.ReactNode] => [
        config[String(item.dataKey)]?.label ?? item.name,
        item.value?.toLocaleString(),
      ])
  return (
    <div
      data-slot="chart-tooltip"
      className="grid min-w-32 gap-0.5 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-popover"
    >
      <p className="font-medium">{title ? title(String(label)) : label}</p>
      {facts.map(([name, value], i) => (
        <p key={i} className="flex justify-between gap-4 text-muted-foreground">
          {name}
          <span className="font-medium text-foreground tabular-nums">{value}</span>
        </p>
      ))}
    </div>
  )
}

export { ChartContainer, ChartTooltip, ChartTooltipContent }
