// Document in use
import { Document, Facts, Markdown, Section } from "voss"

export default function Brief() {
  return (
    <Document>
      <Facts rows={{ Director: "Mira", Length: "42 minutes" }} />
      <Section title="Brief">
        <Markdown>{"Two people take a boat out before anybody is awake. **Neither of them can swim.**"}</Markdown>
      </Section>
    </Document>
  )
}
