// Status in use
import { Inline, Status } from "voss"

export default function States() {
  return (
    <Inline gap="md">
      <Status value="completed" />
      <Status value="in_progress" />
      <Status value="failure" />
      <Status value="skipped" />
    </Inline>
  )
}
