// Badge in use
import { Badge, Inline } from "voss"

export default function Labels() {
  return (
    <Inline>
      <Badge>Draft</Badge>
      <Badge variant="outline">4K</Badge>
      <Badge variant="warning">Late</Badge>
      <Badge variant="destructive">Missing</Badge>
    </Inline>
  )
}
