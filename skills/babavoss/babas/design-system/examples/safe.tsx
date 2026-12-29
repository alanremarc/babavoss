// Safe in use
import { Safe, Stack, Text } from "voss"

function Broken(): never {
  throw Error("No waveform")
}

export default function Mix() {
  return (
    <Stack>
      <Safe>
        <Broken />
      </Safe>
      <Text>The rest stays.</Text>
    </Stack>
  )
}
