// Projects, one project, one document: a level per object, in one column at every width.
import { Facts, Row, Rows, Screen, Section, Text, field, mount, update, useDescription, useFrame } from "voss"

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
  const id = field(frame, "document")
  const document = documents.find((d) => d.id === id)
  const at = field(frame, "project")
  const project = projects.find((p) => p.id === at)
  const drafts = documents.filter((d) => d.state === "Draft")
  useDescription(frame, { title: document?.title ?? project?.title ?? "Projects" })

  // The address holds the objects on the way, so Back takes out the innermost one.
  if (id)
    return (
      <Screen
        id="project/example/projects"
        place={"document " + at + " " + id}
        title={document?.title ?? "Document"}
        detail={document?.state ?? "No longer here"}
        back={{ label: at ? (project?.title ?? "Project") : "Projects", onClick: () => update({ document: null }) }}
      >
        {document && (
          <Section>
            <Text size="read">{document.text}</Text>
          </Section>
        )}
      </Screen>
    )
  if (at)
    return (
      <Screen
        id="project/example/projects"
        place={"project " + at}
        title={project?.title ?? "Project"}
        detail={project ? undefined : "No longer here"}
        back={{ label: "Projects", onClick: () => update({ project: null }) }}
      >
        {project && <Facts rows={{ Owner: project.owner }} />}
        <Rows title="Documents">
          {documents
            .filter((d) => d.project === at)
            .map((d) => (
              <Row key={d.id} id={d.id} title={d.title} value={d.state} onOpen={() => update({ document: d.id })} />
            ))}
        </Rows>
      </Screen>
    )
  // What needs a decision comes first, then the way to everything.
  return (
    <Screen id="project/example/projects" place="projects" title="Projects">
      <Rows title="Still in draft">
        {drafts.map((d) => (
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
    </Screen>
  )
}
mount(<Projects />)
