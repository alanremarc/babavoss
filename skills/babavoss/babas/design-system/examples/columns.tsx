// Rows with columns in use
import { useState } from "react"
import { Film } from "lucide-react"
import { Row, Rows } from "voss"

const cuts = [
  { id: "rough", title: "Rough cut", length: 112, shots: 940 },
  { id: "fine", title: "Fine cut", length: 94, shots: 871 },
  { id: "festival", title: "Festival cut", length: 98, shots: 902 },
]

export default function Cuts() {
  const [sort, setSort] = useState("-length")
  const [by, turn] = sort.startsWith("-") ? [sort.slice(1), -1] : [sort, 1]
  const sorted = [...cuts].sort(
    (a, b) =>
      turn *
      (by === "length" ? a.length - b.length : by === "shots" ? a.shots - b.shots : a.title.localeCompare(b.title))
  )
  return (
    <Rows
      columns={[
        { id: "title", title: "Cut" },
        { id: "shots", title: "Shots" },
        { id: "length", title: "Length", keep: true },
      ]}
      sort={sort}
      onSort={setSort}
    >
      {sorted.map((cut) => (
        <Row
          key={cut.id}
          id={cut.id}
          title={cut.title}
          icon={Film}
          cells={{ shots: cut.shots, length: cut.length + " min" }}
          onOpen={() => {}}
        />
      ))}
    </Rows>
  )
}
