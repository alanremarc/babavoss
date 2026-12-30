// Actions of one object, in its row, a bar, a menu and on keys
import { useState } from "react"
import { Copy, Play, RotateCcw, Trash2 } from "lucide-react"
import { Action, Divider, Menu, Row, Rows, Stack, Text, Toolbar, notify, useActions } from "voss"
import type { MenuAction } from "voss"

const all = ["First take", "Second take", "Third take"]

export default function Takes() {
  const [takes, setTakes] = useState(all)
  const [open, setOpen] = useState(all[0]!)
  const [said, setSaid] = useState("Nothing yet")
  // The same list for the row that is open and for any other one.
  const actionsOf = (take: string): MenuAction[] => [
    { label: "Play", icon: Play, shortcut: "p", run: () => setSaid(take + " plays") },
    {
      label: "Start again",
      icon: RotateCcw,
      shortcut: "r",
      disabled: take === "Third take" && "Has no sound",
      run: () => setSaid(take + " starts again"),
    },
    { label: "Copy its name", icon: Copy, shortcut: "c", divider: true, run: () => setSaid(take + " copied") },
    {
      label: "Remove",
      icon: Trash2,
      danger: true,
      divider: true,
      run() {
        setTakes(takes.filter((t) => t !== take))
        notify({ text: take + " removed", undo: () => setTakes(takes) })
      },
    },
  ]
  const actions = useActions(actionsOf(open))
  return (
    <Stack>
      <Toolbar label={open}>
        <Action {...actions[0]!} />
        <Action {...actions[1]!} />
        <Divider />
        <Menu label="More" align="start" actions={actions} />
      </Toolbar>
      <Rows title="Takes" menu={actionsOf}>
        {takes.map((take) => (
          <Row key={take} id={take} title={take} selected={take === open} onOpen={() => setOpen(take)} />
        ))}
      </Rows>
      <Text tone="muted">{said}</Text>
    </Stack>
  )
}
