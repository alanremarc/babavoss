// Field in use
import { Field, Input, Stack, Textarea } from "voss"

export default function NewTake() {
  return (
    <Stack>
      <Field label="Name">
        <Input placeholder="Scene 12, take 3" />
      </Field>
      <Field label="Note">
        <Textarea />
      </Field>
    </Stack>
  )
}
