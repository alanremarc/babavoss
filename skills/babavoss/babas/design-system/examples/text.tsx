// Text in use
import { Stack, Text } from "voss"

export default function Sizes() {
  return (
    <Stack gap="sm">
      <Text size="display">Display, 24 px</Text>
      <Text size="title" strong>
        Title, 17 px
      </Text>
      <Text size="read">Read, 15 px, for text somebody reads through.</Text>
      <Text>Body, 13 px, for everything short.</Text>
      <Text size="small" tone="muted">
        Small, 12 px, muted
      </Text>
      <Text size="note" tone="subtle">
        Note, 11 px, subtle
      </Text>
      <Text>
        3 late,{" "}
        <Text as="span" tone="danger">
          2 failed
        </Text>
        ,{" "}
        <Text as="span" tone="success">
          all paid
        </Text>
      </Text>
    </Stack>
  )
}
