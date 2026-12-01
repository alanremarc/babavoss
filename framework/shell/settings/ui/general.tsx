// Session behavior in the General settings page.
import type { Handle } from "../../../core/index.ts"
import { ToggleGroup, ToggleGroupItem } from "../../../kit/components/toggle-group"
import { useLive } from "../../ui/tab.tsx"
import type { Settings } from "../src/settings.ts"
import { Line, Section, useSettingAction } from "./parts.tsx"

export function General() {
  const { view: root } = useLive<Pick<Settings, "runtime"> & { sleepAtEnd?: Handle }>("/general")
  const { run, refused } = useSettingAction("/general")

  if (!root) return null

  return (
    <Section title="Sessions">
      <Line
        label="Sleep when the session ends"
        note={root.runtime.sleepAtEnd ? "a minute after Baba hears the session end" : "Baba follows its inactivity timer"}
      >
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          spacing={0}
          value={root.runtime.sleepAtEnd ? "on" : "off"}
          aria-label="Sleep when the session ends"
          onValueChange={(value) => value && void run("sleepAtEnd", root.sleepAtEnd, { on: value === "on" })}
        >
          <ToggleGroupItem value="on">On</ToggleGroupItem>
          <ToggleGroupItem value="off">Off</ToggleGroupItem>
        </ToggleGroup>
      </Line>
      {refused?.at === "sleepAtEnd" && <p role="alert" className="text-destructive">{refused.reason}</p>}
    </Section>
  )
}
