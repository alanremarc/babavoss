// useKeys in use
import { useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button, Inline, Text, useKeys } from "voss"

const takes = ["First take", "Second take", "Third take"]

export default function Takes() {
  const [at, setAt] = useState(0)
  const next = at < takes.length - 1 && (() => setAt(at + 1))
  const previous = at > 0 && (() => setAt(at - 1))
  useKeys({ j: next, k: previous })
  return (
    <Inline>
      <Button
        variant="ghost"
        size="icon"
        hint="Previous take"
        shortcut="k"
        disabled={!previous}
        onClick={previous || undefined}
      >
        <ChevronLeft />
      </Button>
      <Button variant="ghost" size="icon" hint="Next take" shortcut="j" disabled={!next} onClick={next || undefined}>
        <ChevronRight />
      </Button>
      <Text>{takes[at]}</Text>
    </Inline>
  )
}
