// Studio with every slot filled
import { useState } from "react"
import { Captions, Copy, Film, Play, Plus, SlidersHorizontal, Trash2, Volume2 } from "lucide-react"
import {
  Button,
  Field,
  Input,
  Outline,
  Preview,
  Properties,
  Row,
  Rows,
  SearchField,
  Section,
  Segmented,
  Select,
  Stage,
  Strip,
  Studio,
  Switch,
  Textarea,
  Toolbar,
  Transcript,
  Tree,
  copy,
  field,
  update,
  useFrame,
} from "voss"
import type { MenuAction, TreeItem } from "voss"
import { lines, picture, shots } from "./studio-film.ts"

const scenes: TreeItem[] = [
  {
    id: "act-1",
    title: "First act",
    value: 3,
    items: [
      { id: "harbor", title: "Harbor at dawn", icon: Film, value: "0:42" },
      {
        id: "rope",
        title: "The rope",
        icon: Film,
        value: "1:10",
        mark: { tone: "warning", label: "Sound is missing" },
      },
      { id: "circuit", title: "Lake Circuit", icon: Film, value: "0:35" },
    ],
  },
  {
    id: "act-2",
    title: "Second act",
    value: 1,
    items: [{ id: "night", title: "Night drive", icon: Film, value: "2:04" }],
  },
]

const sceneOf = (id: string) => scenes.flatMap((act) => act.items!).find((scene) => scene.id === id)
/** The menu on the row of a scene. While the scene is selected, the bar over the tree offers it too. */
function actionsOf(id: string): MenuAction[] {
  const scene = sceneOf(id)
  return scene ? [{ label: "Copy its name", icon: Copy, run: () => copy(scene.title) }] : []
}

export default function Cut() {
  const frame = useFrame()
  const scene = field(frame, "scene")
  const shot = shots.find((s) => s.id === field(frame, "shot")) ?? shots[1]!
  const [find, setFind] = useState("")
  const found = scenes
    .map((act) => ({ ...act, items: act.items!.filter((s) => s.title.toLowerCase().includes(find.toLowerCase())) }))
    .filter((act) => act.items.length)
  const [film, setFilm] = useState("harbor")
  const [panel, setPanel] = useState("shot")
  const [said, setSaid] = useState("Hold on to the rope.")
  const [who, setWho] = useState("mira")
  const panels = (
    <Segmented
      label="Inspector"
      value={panel}
      onChange={setPanel}
      options={[
        { value: "shot", label: "Shot", icon: SlidersHorizontal },
        { value: "lines", label: "Lines", icon: Captions },
      ]}
    />
  )
  return (
    <Studio
      levels={[
        {
          show: () => ({
            title: "Harbor",
            scope: (
              <Select
                label="Film"
                value={film}
                onChange={setFilm}
                options={[
                  { value: "harbor", label: "Harbor" },
                  { value: "lake", label: "The lake at noon" },
                ]}
              />
            ),
            side: (
              <Outline top={<SearchField search={find} onSearch={setFind} placeholder="Find a scene" />}>
                <Tree
                  id="cut"
                  label="Scenes"
                  open
                  items={found}
                  selected={scene}
                  onSelect={(scene) => update({ scene, shot: null })}
                  menu={actionsOf}
                  empty="No scene has this name"
                />
              </Outline>
            ),
          }),
        },
        {
          fields: ["scene"],
          leave: { shot: null },
          show: () => ({
            title: sceneOf(scene)?.title ?? "Scene",
            toolbar: (
              <Toolbar label="Playback">
                <Button icon={Volume2} pressed>
                  Sound
                </Button>
                <Button icon={Captions}>Subtitles</Button>
              </Toolbar>
            ),
            work: (
              <Stage>
                <Preview label={shot.title} url={picture(shot)} />
              </Stage>
            ),
            inspector:
              panel === "lines" ? (
                <Transcript title="Harbor at dawn" top={panels}>
                  <Rows>
                    {lines.map((l) => (
                      <Row
                        key={l.id}
                        id={l.id}
                        title={l.text}
                        value={l.at}
                        selected={l.shot === shot.id}
                        onOpen={() => update({ shot: l.shot })}
                      />
                    ))}
                  </Rows>
                </Transcript>
              ) : (
                <Properties title={shot.title} top={panels} actions={<Button icon={Trash2}>Remove</Button>}>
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
                      <Textarea value={said} onChange={(e) => setSaid(e.target.value)} />
                    </Field>
                    <Field label="Place">
                      <Input defaultValue="Harbor" />
                    </Field>
                    <Field label="Subtitles">
                      <Switch defaultChecked />
                    </Field>
                  </Section>
                  <Section title="Takes" action={<Button size="icon-sm" hint="Add a take" icon={Plus} />}>
                    <Button icon={Play}>Play the take</Button>
                  </Section>
                </Properties>
              ),
            dock: (
              <Strip ratio={16 / 9} start={<Button icon={Play}>Play</Button>} end="0:42">
                <Rows>
                  {shots.map((s, i) => (
                    <Row
                      key={s.id}
                      id={s.id}
                      title={s.title}
                      picture={picture(s)}
                      value={i + 1}
                      mark={s.missing ? { tone: "warning", label: s.missing } : undefined}
                      selected={s.id === shot.id}
                      onOpen={() => update({ shot: s.id })}
                    />
                  ))}
                </Rows>
              </Strip>
            ),
          }),
        },
      ]}
    />
  )
}
