// Settings in use
import { useState } from "react"
import { Field, Inline, Section, Segmented, Settings, Slider, Switch, Text } from "voss"

export default function Screen() {
  const [size, setSize] = useState("Phone")
  const [volume, setVolume] = useState(60)
  return (
    <Inline>
      <Settings label="Playback">
        <Section title="Screen">
          <Field label="Size">
            <Segmented
              label="Size"
              size="xs"
              value={size}
              onChange={setSize}
              options={["Phone", "Tablet", "Cinema"].map((value) => ({ value, label: value }))}
            />
          </Field>
          <Field label="Subtitles">
            <Switch defaultChecked />
          </Field>
        </Section>
        <Section title="Sound">
          <Field label="Volume">
            <Slider label="Volume" value={volume} onChange={setVolume} />
          </Field>
        </Section>
      </Settings>
      <Text>{`${size}, volume ${volume}`}</Text>
    </Inline>
  )
}
