// The design system of babas: a list of its parts, then one part running, its code and its props.
import {
  Button,
  Card,
  Code,
  Custom,
  Document,
  List,
  Row,
  Rows,
  Section,
  Split,
  Text,
  field,
  mount,
  update,
  useFrame,
} from "voss"
import { Maximize2 } from "lucide-react"
import type { CSSProperties } from "react"
import type { SplitView } from "voss"
import types from "../../references/voss.d.ts?raw"
import { groups } from "./parts.ts"
import type { Part } from "./parts.ts"

/** An export of the framework as voss.d.ts tells it: what it is for and what it takes. */
function told(name: string): { purpose: string; code: string } {
  const start = types.search(new RegExp(`^  export (function|class|interface) ${name}\\b`, "m"))
  const before = types.slice(0, start).trimEnd()
  const comment = before.endsWith("*/")
    ? before
        .slice(before.lastIndexOf("/**") + 3, -2)
        .replace(/\n\s*\* ?/g, " ")
        .trim()
    : ""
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

function all(open: string): SplitView {
  return {
    title: "Design system",
    side: (
      <List>
        {Object.entries(groups).map(([title, parts]) => (
          <Rows key={title} title={title}>
            {parts.map((p) => (
              <Row
                key={p.id}
                id={p.id}
                title={p.title}
                selected={p.id === open}
                onOpen={() => update({ part: p.id })}
              />
            ))}
          </Rows>
        ))}
      </List>
    ),
  }
}
function one(id: string): SplitView {
  const part = Object.values(groups)
    .flat()
    .find((p) => p.id === id)
  if (!part) return { title: "Part", detail: "No longer here" }
  const place: CSSProperties = {
    display: "flex",
    flexDirection: "column",
    height: part.height,
    // The bar over a slot is missing here.
    padding: groups["Slot layouts"]!.includes(part) ? "8px 0 0" : 0,
    overflow: "hidden",
    background: "var(--background)",
  }
  return {
    title: part.title,
    actions: part.height && (
      <Button variant="ghost" size="icon" hint="Give it the whole place" onClick={() => update({ alone: "yes" })}>
        <Maximize2 />
      </Button>
    ),
    work: (
      <Document>
        <Section>
          <Text tone="muted" className="pb-3">
            {purpose(part)}
          </Text>
          <Card style={part.height ? place : undefined}>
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
      </Document>
    ),
  }
}
/** A layout shows what it does with room only when it has some. */
function alone(id: string): SplitView {
  const part = Object.values(groups)
    .flat()
    .find((p) => p.id === id)
  return { title: part?.title ?? "Part", work: <Custom>{part && <part.Example />}</Custom> }
}
function DesignSystem() {
  const id = field(useFrame(), "part")
  return (
    <Split
      id="project/babavoss/design-system"
      levels={[
        { show: () => all(id) },
        {
          fields: ["part"],
          leave: { film: null, scene: null, shot: null, view: null, file: null },
          show: () => one(id),
        },
        { fields: ["alone"], show: () => alone(id) },
      ]}
    />
  )
}
mount(<DesignSystem />)
