// One agent thread: everything that failed in it, and the notes it left.
import { Row, Rows, update } from "@voss/baba"
import { NoteRow } from "./notes.tsx"
import type { Note } from "./notes.tsx"
import type { Thread as Failed } from "./timeline.ts"
import { count } from "./wording.ts"

export function Thread({
  problems,
  notes,
  empty,
}: {
  problems: Failed["problems"]
  notes: readonly Note[]
  empty: string
}) {
  return (
    <>
      <Rows title="Problems" empty={empty}>
        {problems.map(({ id, title, calls }) => (
          <Row
            key={id}
            id={id}
            title={title}
            value={count(calls, "call")}
            onOpen={() => update({ problem: id, thread: null, note: null, show: null })}
          />
        ))}
      </Rows>
      <Rows title="Notes">
        {notes.map((note) => (
          <NoteRow
            key={note.id}
            note={note}
            onOpen={() => update({ view: "notes", note: note.id, thread: null, problem: null, show: null })}
          />
        ))}
      </Rows>
    </>
  )
}
