// Stack in use
import { Button, Stack, Text } from "voss"

export default function Offer() {
  return (
    <Stack gap="sm" align="start">
      <Text strong>Two takes left</Text>
      <Text tone="muted">Both from Tuesday.</Text>
      <Button variant="outline">Watch them</Button>
    </Stack>
  )
}
