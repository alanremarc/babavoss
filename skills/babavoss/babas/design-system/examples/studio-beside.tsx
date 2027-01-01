// A list as the work with its own search, a choice in it that opens its inspector, and a stage that stays loaded behind it
import { useState } from "react"
import { Copy, List as ListIcon, MonitorPlay, PanelRight } from "lucide-react"
import {
  Action,
  Facts,
  List,
  Preview,
  Properties,
  Row,
  Rows,
  SearchField,
  Section,
  Segmented,
  Stage,
  Studio,
  Toolbar,
  copy,
  field,
  update,
  useFrame,
} from "voss"
import type { MenuAction } from "voss"
import { lines, picture, shots } from "./studio-film.ts"

/** One list for the row of a shot and for its inspector. */
function actionsOf(id: string): MenuAction[] {
  const shot = shots.find((s) => s.id === id)
  if (!shot) return []
  return [
    { label: "Copy its name", icon: Copy, run: () => copy(shot.title) },
    { label: "Show its properties", icon: PanelRight, run: () => update({ still: id }) },
  ]
}

export default function Film() {
  const frame = useFrame()
  const listed = field(frame, "view") === "shots"
  const shot = shots.find((s) => s.id === field(frame, "still"))
  const [find, setFind] = useState("")
  const found = shots.filter((s) => s.title.toLowerCase().includes(find.toLowerCase()))
  return (
    <Studio
      levels={[
        {
          show: () => ({
            title: "Harbor",
            toolbar: (
              <Toolbar label="The film">
                <Segmented
                  label="View"
                  icons
                  value={listed ? "shots" : "film"}
                  onChange={(next) => update({ view: next === "shots" ? next : null, still: null })}
                  options={[
                    { value: "film", label: "Film", icon: MonitorPlay },
                    { value: "shots", label: "Shots", icon: ListIcon },
                  ]}
                />
              </Toolbar>
            ),
            stage: (
              <Stage>
                <Preview label="Harbor" url={picture(shots[0]!)} />
              </Stage>
            ),
            work: listed && (
              <List top={<SearchField search={find} onSearch={setFind} placeholder="Find a shot" />}>
                <Rows title="Shots" menu={actionsOf} empty="No shot has this name">
                  {found.map((s) => (
                    <Row
                      key={s.id}
                      id={s.id}
                      title={s.title}
                      picture={picture(s)}
                      mark={s.missing ? { tone: "warning", label: s.missing } : undefined}
                      selected={s === shot}
                      onOpen={() => update({ still: s.id })}
                    />
                  ))}
                </Rows>
              </List>
            ),
          }),
        },
        {
          fields: ["still"],
          show: () => ({
            title: shot?.title ?? "Shot",
            beside: true,
            inspector: shot && (
              <Properties title={shot.title} actions={<Action {...actionsOf(shot.id)[0]!} />}>
                <Section>
                  <Preview label={shot.title} url={picture(shot)} ratio={16 / 9} />
                </Section>
                <Section title="Sound" mark={shot.missing ? { tone: "warning", label: shot.missing } : undefined}>
                  <Facts rows={{ Line: lines.find((l) => l.shot === shot.id)?.text ?? "Nobody speaks" }} />
                </Section>
              </Properties>
            ),
          }),
        },
      ]}
    />
  )
}
