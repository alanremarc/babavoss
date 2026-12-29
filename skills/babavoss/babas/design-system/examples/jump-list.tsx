// Jump list in use
import { useState } from "react"
import { JumpList } from "voss"

export default function Contents() {
  const [current, setCurrent] = useState("cast")
  return (
    <JumpList
      id="contents"
      title="On this page"
      items={[
        { id: "cast", title: "Cast" },
        { id: "crew", title: "Crew" },
        { id: "sound", title: "Sound", nested: true },
      ]}
      current={current}
      onSelect={setCurrent}
    />
  )
}
