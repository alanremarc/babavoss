// Switch in use
import { useState } from "react"
import { Inline, Switch, Text } from "voss"

export default function Proxies() {
  const [on, setOn] = useState(true)
  return (
    <Inline between>
      <Text as="label" id="proxies">
        Use proxies
      </Text>
      <Switch aria-labelledby="proxies" checked={on} onCheckedChange={setOn} />
    </Inline>
  )
}
