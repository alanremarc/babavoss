// Search field in use
import { useState } from "react"
import { Rows, Row, SearchField, Section, Stack } from "voss"

const films = ["Harbor", "North Ridge", "Lake Circuit"]

export default function Find() {
  const [q, setQ] = useState("")
  return (
    <Stack gap="sm">
      <Section>
        <SearchField placeholder="Find a film" search={q} onSearch={setQ} />
      </Section>
      <Rows empty="No film by that name">
        {films
          .filter((name) => name.toLowerCase().includes(q.toLowerCase()))
          .map((name) => (
            <Row key={name} id={name} title={name} onOpen={() => {}} />
          ))}
      </Rows>
    </Stack>
  )
}
