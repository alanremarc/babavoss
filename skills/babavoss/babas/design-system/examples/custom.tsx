// Custom in use
import { Custom, Text } from "voss"

export default function Map() {
  return (
    <Custom>
      <svg viewBox="0 0 200 60" style={{ flex: 1 }} fill="none" stroke="var(--foreground)">
        <path d="M10 40Q60 0 100 30T190 20" strokeDasharray="4 4" />
      </svg>
      <Text tone="muted">Harbor to the lake</Text>
    </Custom>
  )
}
