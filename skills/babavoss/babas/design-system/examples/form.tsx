// Form in use
import { useState } from "react"
import { Button, Facts, Form, Stack } from "voss"

export default function Shot() {
  const [shot, setShot] = useState({ name: "Pier at dawn", light: "natural", note: "" })
  const [open, setOpen] = useState(false)
  return (
    <Stack>
      <Facts rows={{ Shot: shot.name, Light: shot.light, Note: shot.note || "None" }} />
      <Button variant="outline" onClick={() => setOpen(true)}>
        Edit
      </Button>
      {open && (
        <Form
          id="shot 12"
          title="Shot 12"
          fields={{
            name: { label: "Name", value: shot.name, suggest: ["Pier at dawn", "Harbor wall"] },
            light: {
              label: "Light",
              value: shot.light,
              options: [
                { value: "natural", label: "Natural" },
                { value: "staged", label: "Staged" },
              ],
            },
            note: { label: "Note", value: shot.note, kind: "short" },
          }}
          save={async (values) => {
            if (!values.name) throw Error("A shot needs a name")
            setShot(values)
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </Stack>
  )
}
