// Hint in use
import { Hint, Text } from "voss"

export default function Term() {
  return (
    <Hint label="Edit decision list">
      <Text as="span" tabIndex={0}>
        EDL
      </Text>
    </Hint>
  )
}
