// Scroll in use
import { Scroll, Text } from "voss"

export default function Log() {
  return (
    <div style={{ display: "flex", height: 100 }}>
      <Scroll>
        {Array.from({ length: 20 }, (_, i) => (
          <Text key={i}>Take {i + 1}</Text>
        ))}
      </Scroll>
    </div>
  )
}
