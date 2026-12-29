// A plain bar chart. Recharts loads only for a view that shows one.
import { useEffect, useState } from "react"
import type { ComponentType } from "react"

export interface BarChartProps {
  /** What the values are, for the tooltip and for a screen reader. */
  label: string
  data: readonly { name: string; value: number }[]
  height?: number
  /** How many names have room under the bars, counted back from the last. */
  names?: number
  format?: (value: number) => string
}
let Bars: ComponentType<BarChartProps> | undefined

/** One bar per day, week or name. The space for it is there before it is. */
export function BarChart(props: BarChartProps) {
  const height = props.height ?? 80
  const [failure, setFailure] = useState<Error>()
  const [, setLoaded] = useState(!!Bars)
  // Suspense would hold the chart back for 300 ms after it has arrived.
  useEffect(() => {
    if (Bars) return
    import("./bar-chart-view.tsx").then((view) => {
      Bars = view.default
      setLoaded(true)
    }, setFailure)
  }, [])
  if (failure) throw failure
  return <div style={{ height }}>{Bars && <Bars {...props} height={height} />}</div>
}
