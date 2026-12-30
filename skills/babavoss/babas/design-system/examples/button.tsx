// Button in use
import { Plus, Trash2 } from "lucide-react"
import { Button, Inline } from "voss"

export default function Actions() {
  return (
    <Inline>
      <Button>Export</Button>
      <Button variant="outline">
        <Plus /> Add take
      </Button>
      <Button variant="ghost">Skip</Button>
      <Button variant="ghost" size="icon" hint="Delete">
        <Trash2 />
      </Button>
      <Button disabled="The film is locked">Cut</Button>
    </Inline>
  )
}
