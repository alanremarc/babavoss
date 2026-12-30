// Section in use
import { Pencil } from "lucide-react"
import { Button, Section, Text } from "voss"

export default function Notes() {
  return (
    <Section
      title="Notes"
      mark={{ tone: "warning", label: "One is open" }}
      action={
        <Button variant="ghost" size="icon-sm" hint="Edit">
          <Pencil />
        </Button>
      }
    >
      <Text size="read">Hold the last shot four frames longer.</Text>
    </Section>
  )
}
