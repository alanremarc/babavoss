// Markdown in use
import { useState } from "react"
import { Markdown } from "voss"

const notes = `
## Harbor, day 3

The **pier** shots work. See the [call sheet](https://example.com/sheet)
and the [notes on light](light.md).

- [x] Wide at dawn
- [ ] Close-up of the rope

> [!WARNING]
> The tide is high at 9:40.

| Shot | Takes |
| --- | --- |
| \`12A\` | 4 |
| \`12B\` | 7 |
`

export default function Notes() {
  const [opened, open] = useState("")
  return <Markdown link={(path) => () => open(path)}>{opened ? `Opened \`${opened}\`` : notes}</Markdown>
}
