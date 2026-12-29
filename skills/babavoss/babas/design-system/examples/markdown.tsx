// Markdown in use
import { Markdown } from "voss"

const notes = `
## Harbor, day 3

The **pier** shots work. See the [call sheet](https://example.com/sheet).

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
  return <Markdown>{notes}</Markdown>
}
