// Scroll in use
import { Badge, Inline, Scroll, Stack, Text } from "voss"

const takes = Array.from({ length: 20 }, (_, i) => `Take ${i + 1}`)

export default function Log() {
  return (
    <Stack>
      <div style={{ display: "flex", height: 100 }}>
        <Scroll>
          {takes.map((take) => (
            <Text key={take}>{take}</Text>
          ))}
        </Scroll>
      </div>
      <Scroll>
        <Inline wrap={false}>
          {takes.map((take) => (
            <Badge key={take}>{take}</Badge>
          ))}
        </Inline>
      </Scroll>
    </Stack>
  )
}
