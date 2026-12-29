// Draws the bar chart with Recharts, in the shared theme
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts"
import type { BarChartProps } from "./bar-chart.tsx"

export default function Bars({ label, data, height = 80, names = 4, format = String }: BarChartProps) {
  const every = Math.max(1, Math.ceil(data.length / names))
  return (
    <div
      role="img"
      aria-label={label}
      className="text-xs [&_.recharts-cartesian-axis-tick_text]:fill-subtle-foreground [&_.recharts-layer]:outline-none [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-surface]:outline-none"
    >
      <ResponsiveContainer height={height} initialDimension={{ width: 360, height }}>
        <BarChart
          accessibilityLayer
          data={[...data]}
          margin={{ top: 4, right: 10, bottom: 0, left: 10 }}
          barCategoryGap="15%"
        >
          <XAxis
            dataKey="name"
            axisLine={{ stroke: "var(--border)" }}
            tickLine={false}
            height={20}
            tickMargin={4}
            interval={0}
            tickFormatter={(name: string, i: number) => ((data.length - 1 - i) % every ? "" : name)}
          />
          <Tooltip
            isAnimationActive={false}
            content={({ active, payload, label: name }) =>
              active && payload.length ? (
                <div className="grid min-w-32 gap-0.5 rounded-lg border bg-popover px-2.5 py-1.5 text-popover-foreground shadow-popover">
                  <p className="font-medium">{name}</p>
                  <p className="flex justify-between gap-4 text-muted-foreground">
                    {label}
                    <span className="font-medium text-foreground tabular-nums">
                      {format(Number(payload[0]!.value))}
                    </span>
                  </p>
                </div>
              ) : null
            }
          />
          <Bar dataKey="value" fill="var(--chart-1)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
