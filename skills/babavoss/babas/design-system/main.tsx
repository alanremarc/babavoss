// The design system of babas: a list of its parts, then one part running, its code and its props.
import { Card, Code, Row, Rows, Screen, Section, field, mount, update, useDescription, useFrame } from "voss"
import types from "../../references/voss.d.ts?raw"
import { groups } from "./parts.ts"
import type { Part } from "./parts.ts"

/** An export of the framework as voss.d.ts tells it: what it is for and what it takes. */
function told(name: string): { purpose: string; code: string } {
  const start = types.search(new RegExp(`^  export (function|class|interface) ${name}\\b`, "m"))
  const before = types.slice(0, start).trimEnd()
  const comment = before.endsWith("*/") ? before.slice(before.lastIndexOf("/**") + 3, -2).trim() : ""
  const lines = types.slice(start).split("\n")
  // The declaration ends where the next one at the same depth begins.
  const end = lines.findIndex((line, i) => i > 0 && (!line || /^  (\/\*\*|export|type) ?/.test(line)))
  const own = lines.slice(0, end).map((line) => line.slice(2).replace(/^export /, ""))
  const named = /\b(?!Component)[A-Z]\w*Props\b/.exec(own[0]!.replace(name, ""))
  return {
    // Every comment starts with a sentence that stands alone.
    purpose: comment.split(/(?<=\.) /)[0]!.replaceAll("`", ""),
    code: [comment && "// " + comment, ...own, ...(named ? ["", told(named[0]).code] : [])]
      .filter((l) => l !== undefined)
      .join("\n")
      .trim(),
  }
}
const purpose = (part: Part) => part.purpose ?? told(part.names[0]!).purpose

function DesignSystem() {
  const frame = useFrame()
  const id = field(frame, "part")
  const part = Object.values(groups)
    .flat()
    .find((p) => p.id === id)
  useDescription(frame, { title: part?.title ?? "Design system" })
  if (id)
    return (
      <Screen
        id="project/babavoss/design-system"
        place={id}
        title={part?.title ?? "Part"}
        detail={part ? purpose(part) : "No longer here"}
        back={{ label: "Design system", onClick: () => update({ part: null }) }}
      >
        {part && (
          <>
            <Section>
              <Card
                style={
                  part.height
                    ? { height: part.height, padding: 0, overflow: "hidden", background: "var(--background)" }
                    : undefined
                }
              >
                <part.Example />
              </Card>
            </Section>
            <Section title="Code">
              <Code>{part.code.replace(/^\/\/.*\n/, "").trim()}</Code>
            </Section>
            {!!part.names.length && (
              <Section title="Props">
                <Code>{part.names.map((name) => told(name).code).join("\n\n")}</Code>
              </Section>
            )}
          </>
        )}
      </Screen>
    )
  return (
    <Screen id="project/babavoss/design-system" place="parts" title="Design system">
      {Object.entries(groups).map(([title, parts]) => (
        <Rows key={title} title={title}>
          {parts.map((p) => (
            <Row key={p.id} id={p.id} title={p.title} detail={purpose(p)} onOpen={() => update({ part: p.id })} />
          ))}
        </Rows>
      ))}
    </Screen>
  )
}
mount(<DesignSystem />)
