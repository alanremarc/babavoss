// Settings in use
import { useState } from "react"
import { ListFilter } from "lucide-react"
import { Field, Inline, SearchField, Section, Segmented, Settings, Slider, Stack, Switch, Text } from "voss"

const all = "All"

export default function Screen() {
  const [size, setSize] = useState("Phone")
  const [volume, setVolume] = useState(60)
  const [words, setWords] = useState("")
  const [state, setState] = useState("Open")
  return (
    <Stack>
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
      <Inline>
        <SearchField placeholder="Find a note" search={words} onSearch={setWords} />
        <Settings label="Filter" icon={ListFilter} size="icon" pressed={state !== all}>
          <Field label="State">
            <Segmented
              label="State"
              size="xs"
              value={state}
              onChange={setState}
              options={[all, "Open", "Done"].map((value) => ({ value, label: value }))}
            />
          </Field>
        </Settings>
      </Inline>
    </Stack>
  )
}
