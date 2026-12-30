// Field in use
import { useState } from "react"
import { Field, Input, Stack, Textarea } from "voss"

export default function NewTake() {
  const [name, setName] = useState("")
  return (
    <Stack>
      <Field label="Name" error={!name.trim() && "Needs a name"}>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Note">
        <Textarea />
      </Field>
    </Stack>
  )
}
