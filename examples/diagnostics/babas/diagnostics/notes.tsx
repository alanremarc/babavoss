// Open feedback notes from agents, newest first. Closing one takes it off the list and keeps it on record.
import { useState } from "react"
import { Check } from "lucide-react"
import { Button, Row, Rows, update, when } from "@voss/baba"
import { tools } from "../../dist/client.ts"

export type Note = { id: string; at: string; thread: string; title: string; text: string; closed: boolean }

export function NoteRow({ note, onOpen }: { note: Note; onOpen: () => void }) {
  return <Row id={note.id} title={note.text} value={when(note.at)} onOpen={onOpen} />
}

export function Notes({ notes, empty }: { notes: readonly Note[]; empty: string }) {
  return (
    <Rows empty={empty}>
      {notes.map((note) => (
        <NoteRow key={note.id} note={note} onOpen={() => update({ note: note.id })} />
      ))}
    </Rows>
  )
}

export function NoteText({ note, onThread }: { note: Note; onThread: (id: string) => void }) {
  return (
    <>
      <p className="px-2.5 text-[0.9375rem]/relaxed whitespace-pre-wrap select-text [overflow-wrap:anywhere]">
        {note.text}
      </p>
      {note.thread && (
        <Rows title="Thread">
          <Row id={note.thread} title={note.title || "Untitled thread"} onOpen={() => onThread(note.thread)} />
        </Rows>
      )}
    </>
  )
}

export function CloseNote({ id, onClosed }: { id: string; onClosed: () => void }) {
  const [state, setState] = useState<"open" | "busy" | "failed">("open")
  async function close() {
    setState("busy")
    try {
      await tools.notes.close({ id })
      onClosed()
      update({ view: "notes", note: null }, true)
    } catch {
      setState("failed")
    }
  }
  return (
    <>
      {state === "failed" && (
        <span role="alert" className="text-sm text-destructive">
          Couldn’t close it
        </span>
      )}
      <Button variant="outline" className="px-2.5" disabled={state === "busy"} onClick={() => void close()}>
        <Check /> Close note
      </Button>
    </>
  )
}
