// Projects, one project, one document: a level per object, in one column at every width.
import { Facts, Levels, Row, Rows, Section, Text, field, mount, update, useFrame } from "voss"
import type { Shown } from "voss"

const projects = [
  { id: "atlas", title: "Atlas", owner: "Mira" },
  { id: "harbor", title: "Harbor", owner: "Jon" },
]
const documents = [
  { id: "outline", project: "atlas", title: "Outline", state: "Draft", text: "Two approaches to the opening scene." },
  { id: "credits", project: "atlas", title: "Credits", state: "Ready", text: "Cast and production team." },
  { id: "route", project: "harbor", title: "Route", state: "Ready", text: "Three stops along the coast." },
]

function Projects() {
  const frame = useFrame()

  // What needs a decision comes first, then the way to everything.
  function ofAll(): Shown {
    return {
      title: "Projects",
      body: (
        <>
          <Rows title="Still in draft">
            {documents
              .filter((d) => d.state === "Draft")
              .map((d) => (
                <Row
                  key={d.id}
                  id={d.id}
                  title={d.title}
                  value={projects.find((p) => p.id === d.project)?.title}
                  onOpen={() => update({ document: d.id })}
                />
              ))}
          </Rows>
          <Rows title="All projects" empty="No projects">
            {projects.map((p) => (
              <Row key={p.id} id={p.id} title={p.title} value={p.owner} onOpen={() => update({ project: p.id })} />
            ))}
          </Rows>
        </>
      ),
    }
  }
  function ofProject(): Shown {
    const project = projects.find((p) => p.id === field(frame, "project"))
    if (!project) return { title: "Project", detail: "No longer here" }
    return {
      title: project.title,
      body: (
        <>
          <Facts rows={{ Owner: project.owner }} />
          <Rows title="Documents">
            {documents
              .filter((d) => d.project === project.id)
              .map((d) => (
                <Row key={d.id} id={d.id} title={d.title} value={d.state} onOpen={() => update({ document: d.id })} />
              ))}
          </Rows>
        </>
      ),
    }
  }
  function ofDocument(): Shown {
    const document = documents.find((d) => d.id === field(frame, "document"))
    if (!document) return { title: "Document", detail: "No longer here" }
    return {
      title: document.title,
      detail: document.state,
      body: (
        <Section>
          <Text size="read">{document.text}</Text>
        </Section>
      ),
    }
  }
  return (
    <Levels
      id="project/example/projects"
      levels={[{ show: ofAll }, { fields: ["project"], show: ofProject }, { fields: ["document"], show: ofDocument }]}
    />
  )
}
mount(<Projects />)
