// Open feedback notes from agents, newest first. Closing one takes it off the list and keeps it on record.
import { Check } from "lucide-react"
import { Button, exactly, when } from "@voss/baba"

export type Note = { id: string; at: string; thread: string; title: string; text: string; closed: boolean }

export function Notes({ notes, empty, close }: { notes: readonly Note[]; empty: string; close: (id: string) => void }) {
  return (
    <div className="avatar-room flex min-h-0 flex-1 flex-col min-[1440px]:pb-3">
      <div className="pane flex-1">
        <ul aria-label="Notes" className="rounded-2xl border border-border-subtle bg-card p-1.5">
          {notes.map((note) => (
            <li key={note.id} data-note={note.id} className="flex items-start gap-4 px-2.5 py-2.5">
              <div className="grid min-w-0 flex-1 gap-1">
                <p className="max-w-prose text-base select-text [overflow-wrap:anywhere]">{note.text}</p>
                <p className="text-xs text-subtle-foreground" title={exactly(note.at)}>
                  {[note.title, when(note.at)].filter(Boolean).join(" · ")}
                </p>
              </div>
              <Button variant="outline" onClick={() => close(note.id)}>
                <Check /> Close
              </Button>
            </li>
          ))}
          {!notes.length && <li className="px-2.5 py-6 text-center text-muted-foreground">{empty}</li>}
        </ul>
      </div>
    </div>
  )
}
