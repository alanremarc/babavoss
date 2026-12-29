// Segmented in use
import { useState } from "react"
import { Segmented } from "voss"

export default function Display() {
  const [view, setView] = useState("read")
  return (
    <Segmented
      label="Display"
      value={view}
      options={[
        { value: "read", label: "Read" },
        { value: "source", label: "Source" },
      ]}
      onChange={setView}
    />
  )
}
