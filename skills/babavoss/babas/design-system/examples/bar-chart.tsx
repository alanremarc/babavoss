// Bar chart in use
import { BarChart, day } from "voss"

const takes = [4, 9, 6, 12, 3, 0, 7]

export default function Takes() {
  return (
    <BarChart
      label="Takes"
      data={takes.map((value, i) => ({ name: day(Date.now() - (takes.length - 1 - i) * 86400000), value }))}
    />
  )
}
