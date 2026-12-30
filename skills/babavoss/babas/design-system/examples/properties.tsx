// Properties in use
import { useState } from "react"
import { Eye, Trash2, WandSparkles } from "lucide-react"
import { Button, Field, Input, Menu, Properties, Row, Rows, Section, Select, Slider, Switch, Textarea } from "voss"
import { picture, shots } from "./studio-film.ts"

export default function Shot() {
  const [who, setWho] = useState("mira")
  const [after, setAfter] = useState("Nothing")
  const [take, setTake] = useState("rope")
  const [volume, setVolume] = useState(80)
  const [saved, setSaved] = useState("Hold on to the rope, and do not let go before I say so.")
  const [line, setLine] = useState(saved)
  return (
    <Properties
      title="Hands on the rope"
      actions={<Button icon={Trash2}>Remove</Button>}
      unsaved={{
        count: line === saved ? 0 : 1,
        blocked: !line.trim() && "Text needs words",
        save: async () => setSaved(line),
        discard() {
          setLine(saved)
          return () => setLine(line)
        },
      }}
    >
      <Section title="Line">
        <Field label="Speaker">
          <Select
            label="Speaker"
            value={who}
            onChange={setWho}
            options={[
              { value: "mira", label: "Mira", color: "oklch(0.72 0.15 60)" },
              { value: "jon", label: "Jon", color: "oklch(0.7 0.14 250)" },
            ]}
          />
        </Field>
        <Field label="Text" action={<Button icon={Eye}>Show the line</Button>} error={!line.trim() && "Needs words"}>
          <Textarea value={line} onChange={(e) => setLine(e.target.value)} />
        </Field>
        <Field label="Place">
          <Input defaultValue="Harbor" />
        </Field>
        <Field label="Subtitles">
          <Switch defaultChecked />
        </Field>
      </Section>
      <Section title="Picture" mark={{ tone: "busy", label: "Is being drawn" }}>
        <Field label="Drawn after">
          <Menu
            label="Drawn after"
            actions={["Nothing", "Mira", "The harbor"].map((label) => ({
              label,
              checked: label === after,
              run: () => setAfter(label),
            }))}
          >
            <Button>{after}</Button>
          </Menu>
        </Field>
      </Section>
      <Rows title="Versions" pictures={16 / 9}>
        {shots.slice(1, 4).map((s, i) => (
          <Row
            key={s.id}
            id={s.id}
            title={"Version " + (i + 1)}
            picture={picture(s)}
            selected={s.id === take}
            onOpen={() => setTake(s.id)}
          />
        ))}
      </Rows>
      <Section title="Sound">
        <Field label="Volume">
          <Slider label="Volume" value={volume} onChange={setVolume} />
        </Field>
        <Button icon={WandSparkles}>Clean the take</Button>
      </Section>
    </Properties>
  )
}
