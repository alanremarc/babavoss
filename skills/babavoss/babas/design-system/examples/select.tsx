// Select in use
import { useState } from "react"
import { Select } from "voss"

export default function Format() {
  const [format, setFormat] = useState("prores")
  return (
    <Select
      label="Format"
      value={format}
      options={[
        { value: "prores", label: "ProRes 422" },
        { value: "h265", label: "H.265" },
        { value: "dnx", label: "DNxHR" },
      ]}
      onChange={setFormat}
    />
  )
}
