// Test firmware, not an example of a baba: notes it keeps, one it writes to a file, and a few host calls

import { getHost, registerBaba } from "babavoss/core"
import type { ActResult, BabaFirmware, BabaView, Found } from "babavoss/contracts"

interface NotesState {
  notes: string[]
  picked: number | null
  /** The note added or written last. */
  last: string | null
  tree: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : []
}

function refusal(reason: string): ActResult {
  return { ok: false, status: 422, reason }
}

function createNotes(): BabaFirmware {
  const empty = (): NotesState => ({ notes: [], picked: null, last: null, tree: null })
  let state = empty()

  return {
    form: "notes/1",
    about: {
      name: "notes",
      description: "Test firmware: the notes of one baba, and a file it writes one to",
      version: "0.1.0",
      paths: { write: ["$BABA_FOLDER/notes.txt"] },
      calls: [
        { call: "host.exec", label: "Read git state", kind: "read" },
        { call: "host.fs.write", label: "Write notes.txt", kind: "change" },
      ],
    },

    async view(route: string): Promise<BabaView> {
      const one = /^\/own\/(\d+)$/.exec(route)

      if (one) {
        const text = state.notes[Number(one[1]) - 1]

        return { route, title: text ?? "No such note", facts: text === undefined ? { found: false } : { text }, actions: [] }
      }

      return {
        route: "/",
        title: `Notes (${state.notes.length})`,
        facts: {
          own: state.notes,
          picked: state.picked,
          ...(state.tree ? { tree: state.tree } : {}),
        },
        actions: [
          {
            name: "add",
            description: "Add a note",
            params: { text: { type: "string", required: true, description: "What the note says" } },
          },
          {
            name: "write",
            description: "Write one note to notes.txt in the folder, in place of what it holds",
            params: { text: { type: "string", required: true, description: "What the note says" } },
          },
          { name: "pick", description: "Mark one of the own notes", params: { n: { type: "number", required: true, description: "Its number, from 1" } } },
          { name: "where", description: "Read which commit and branch the folder is on" },
        ],
        links: state.notes.map((_, i) => `/own/${i + 1}`),
      }
    },

    async act(action: string, payload?: unknown): Promise<ActResult> {
      const data = isRecord(payload) ? payload : {}

      if (action === "add" || action === "write") {
        const text = typeof data.text === "string" ? data.text.trim() : ""

        if (!text) {
          return refusal("text is required")
        }
        if (action === "write") {
          await getHost().fs.write({ path: "notes.txt", content: `${text}\n`, label: "Write notes.txt" })
        } else {
          state.notes.push(text)
        }
        state.last = text

        return { ok: true, summary: `${action === "add" ? "added" : "wrote"} "${text}"` }
      }
      if (action === "pick") {
        const n = Number(data.n)

        if (!Number.isInteger(n) || n < 1 || n > state.notes.length) {
          return refusal(`there is no own note ${String(data.n)}`)
        }
        state.picked = n

        return { ok: true, quiet: true, summary: `picked ${n}` }
      }
      if (action === "where") {
        const git = (...args: string[]) => getHost().exec({ command: "git", args, label: "Read git state" })
        const head = await git("rev-parse", "--short", "HEAD")
        const branch = await git("rev-parse", "--abbrev-ref", "HEAD")
        const status = await git("status", "--porcelain")

        state.tree = `${head.stdout.trim()} on ${branch.stdout.trim()}${status.stdout.trim() ? ", with changes" : ""}`

        return { ok: true, summary: state.tree }
      }

      return refusal(`unknown action ${action}`)
    },

    dump(): unknown {
      return JSON.parse(JSON.stringify(state))
    },

    boot(found: Found | null): void {
      const saved = found?.body

      state = isRecord(saved)
        ? {
            notes: texts(saved.notes),
            picked: typeof saved.picked === "number" ? saved.picked : null,
            last: typeof saved.last === "string" ? saved.last : null,
            tree: typeof saved.tree === "string" ? saved.tree : null,
          }
        : empty()
    },
  }
}

registerBaba(createNotes())
