// Properties in use
import { useState } from "react"
import { Trash2, WandSparkles } from "lucide-react"
import { Button, Field, Input, Properties, Section, Select, Switch, Textarea } from "voss"

export default function Shot() {
  const [who, setWho] = useState("mira")
  return (
    <Properties title="Hands on the rope" actions={<Button icon={Trash2}>Remove</Button>}>
      <Section title="Line">
        <Field label="Speaker">
          <Select
            label="Speaker"
            value={who}
            onChange={setWho}
            options={[
              { value: "mira", label: "Mira" },
              { value: "jon", label: "Jon" },
            ]}
          />
        </Field>
        <Field label="Text">
          <Textarea defaultValue="Hold on to the rope, and do not let go before I say so." />
        </Field>
        <Field label="Place">
          <Input defaultValue="Harbor" />
        </Field>
        <Field label="Subtitles">
          <Switch defaultChecked />
        </Field>
      </Section>
      <Section title="Sound">
        <Button icon={WandSparkles}>Clean the take</Button>
      </Section>
    </Properties>
  )
}
