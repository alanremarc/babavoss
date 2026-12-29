// Action menu in use
import { Copy, Trash2 } from "lucide-react"
import { ActionMenu, Card, Text } from "voss"

export default function Take() {
  return (
    <ActionMenu
      actions={() => [
        { label: "Duplicate", icon: Copy, run: () => {} },
        { label: "Delete", icon: Trash2, run: () => {}, divider: true },
      ]}
    >
      <Card>
        <Text>Take 3, right click</Text>
      </Card>
    </ActionMenu>
  )
}
