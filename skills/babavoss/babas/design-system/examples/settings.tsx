// Settings in use
import { useState } from "react"
import { ListFilter } from "lucide-react"
import {
  Action,
  Facts,
  Field,
  Inline,
  SearchField,
  Section,
  Segmented,
  Select,
  Settings,
  Slider,
  Stack,
  Switch,
  Text,
} from "voss"

const all = "All"
const sizes = { Phone: "390 × 844", Tablet: "820 × 1180", Cinema: "1920 × 1080" }
type Size = keyof typeof sizes

export default function Screen() {
  const [size, setSize] = useState<Size>("Phone")
  const [language, setLanguage] = useState("en")
  const [running, setRunning] = useState(true)
  const [built, setBuilt] = useState("31 Dec, 00:49")
  const [volume, setVolume] = useState(60)
  const [words, setWords] = useState("")
  const [state, setState] = useState("Open")
  return (
    <Stack>
      <Inline>
        <Settings label="Playback">
          <Section title="Picture">
            <Field label="Size">
              <Segmented
                label="Size"
                size="xs"
                value={size}
                onChange={setSize}
                options={(Object.keys(sizes) as Size[]).map((value) => ({ value, label: value }))}
              />
            </Field>
            <Facts rows={{ Screen: sizes[size] }} />
            <Field label="Language">
              <Select
                label="Language"
                value={language}
                onChange={setLanguage}
                options={[
                  { value: "en", label: "English" },
                  { value: "es", label: "Spanish" },
                ]}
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
          <Section title="Preview">
            <Facts
              rows={{
                Server: (
                  <Inline between>
                    {running ? "Running" : "Stopped"}
                    <Inline gap="xs">
                      <Action run={() => setRunning(true)}>{running ? "Restart" : "Start"}</Action>
                      {running && <Action run={() => setRunning(false)}>Stop</Action>}
                    </Inline>
                  </Inline>
                ),
                Build: (
                  <Inline between>
                    {built}
                    <Action run={() => setBuilt("1 Jan, 09:30")}>Build again</Action>
                  </Inline>
                ),
              }}
            />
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
