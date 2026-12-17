// Phase 1 logic for the headless script-only notes skill (zero host/runtime imports)

import type {
  ActResult,
  HandleDescriptor,
  HostCapabilityClient,
  SurfaceGlobal,
  ViewSnapshot,
} from "../../src/contracts/index.ts"

interface NoteItem {
  readonly id: number
  readonly text: string
  readonly tag?: string
}

interface NotesState {
  nextId: number
  notes: NoteItem[]
  lastExport?: { readonly file: string; readonly count: number }
}

function defaultState(): NotesState {
  return { nextId: 1, notes: [] }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function renderMarkdown(notes: readonly NoteItem[]): string {
  const lines = ["# Session Notes", ""]

  for (const note of notes) {
    const tagPart = note.tag ? ` [${note.tag}]` : ""
    lines.push(`- (#${note.id})${tagPart} ${note.text}`)
  }

  return `${lines.join("\n")}\n`
}

export function createNotesSurface(getHost: () => HostCapabilityClient | undefined): SurfaceGlobal {
  let state: NotesState = defaultState()

  function buildHandles(): readonly HandleDescriptor[] {
    const handles: HandleDescriptor[] = [
      {
        name: "add",
        description: "Add a new note",
        params: {
          text: { type: "string", required: true, description: "Note text" },
          tag: { type: "string", required: false, description: "Optional tag" },
        },
      },
    ]

    if (state.notes.length > 0) {
      handles.push(
        {
          name: "remove",
          description: "Remove a note by id",
          params: {
            id: { type: "number", required: true, description: "Note id" },
          },
        },
        {
          name: "export",
          description: "Export notes to markdown under notes/ (requires host.fs.write)",
          params: {
            file: { type: "string", required: false, description: "Filename inside notes/ (default: summary.md)" },
          },
        },
      )
    }

    return handles
  }

  return {
    view(route: string): ViewSnapshot {
      const normalized = route.startsWith("/") ? route : `/${route}`

      if (normalized.startsWith("/note/")) {
        const id = Number(normalized.slice("/note/".length))
        const found = state.notes.find((n) => n.id === id)

        return {
          route: normalized,
          title: found ? `Note #${found.id}` : "Note Not Found",
          facts: found ? { found: true, note: found } : { found: false, id },
          handles: found
            ? [{ name: "remove", description: "Remove this note", params: { id: { type: "number", required: true } } }]
            : [],
          links: ["/"],
        }
      }

      return {
        route: "/",
        title: `Notes (${state.notes.length})`,
        facts: {
          count: state.notes.length,
          notes: state.notes.map((n) => ({ id: n.id, text: n.text, ...(n.tag ? { tag: n.tag } : {}) })),
          ...(state.lastExport ? { lastExport: state.lastExport } : {}),
        },
        handles: buildHandles(),
        links: state.notes.map((n) => `/note/${n.id}`),
      }
    },

    async act(handle: string, payload?: unknown): Promise<ActResult> {
      const data = isRecord(payload) ? payload : {}

      if (handle === "add") {
        const text = typeof data.text === "string" ? data.text.trim() : ""

        if (text.length === 0) {
          return { ok: false, status: 422, reason: "text must be a non-empty string" }
        }
        const tag = typeof data.tag === "string" && data.tag.trim().length > 0 ? data.tag.trim() : undefined
        const note: NoteItem = {
          id: state.nextId,
          text,
          ...(tag ? { tag } : {}),
        }
        state.nextId += 1
        state.notes.push(note)

        return { ok: true, route: "/", summary: `added note #${note.id}` }
      }

      if (handle === "remove") {
        if (state.notes.length === 0) {
          return { ok: false, status: 422, reason: "no notes to remove" }
        }
        const id = typeof data.id === "number" ? data.id : Number(data.id)
        const idx = state.notes.findIndex((n) => n.id === id)

        if (idx === -1) {
          return { ok: false, status: 422, reason: `note #${String(data.id)} not found` }
        }
        state.notes.splice(idx, 1)

        return { ok: true, route: "/", summary: `removed note #${id}` }
      }

      if (handle === "export") {
        if (state.notes.length === 0) {
          return { ok: false, status: 422, reason: "cannot export when there are no notes" }
        }
        const rawFile = typeof data.file === "string" && data.file.trim().length > 0
          ? data.file.trim()
          : "summary.md"

        if (rawFile.includes("..") || rawFile.startsWith("/")) {
          return { ok: false, status: 422, reason: "file must be a relative filename inside notes/" }
        }

        const host = getHost()

        if (!host) {
          return { ok: false, status: 422, reason: "host capability client is unavailable" }
        }

        const target = rawFile.startsWith("notes/") ? rawFile : `notes/${rawFile}`
        await host.fs.write({ path: target, content: renderMarkdown(state.notes) })
        state.lastExport = { file: target, count: state.notes.length }

        return { ok: true, route: "/", summary: `exported ${state.notes.length} note(s) to ${target}` }
      }

      return { ok: false, status: 422, reason: `unknown handle "${handle}"` }
    },

    dump(): unknown {
      return JSON.parse(JSON.stringify(state))
    },

    load(snapshot: unknown): void {
      if (!isRecord(snapshot)) {
        state = defaultState()

        return
      }
      const nextId = typeof snapshot.nextId === "number" ? snapshot.nextId : 1
      const rawNotes = Array.isArray(snapshot.notes) ? snapshot.notes : []
      const notes: NoteItem[] = []

      for (const item of rawNotes) {
        if (isRecord(item) && typeof item.id === "number" && typeof item.text === "string") {
          notes.push({
            id: item.id,
            text: item.text,
            ...(typeof item.tag === "string" ? { tag: item.tag } : {}),
          })
        }
      }

      const lastExport = isRecord(snapshot.lastExport) &&
        typeof snapshot.lastExport.file === "string" &&
        typeof snapshot.lastExport.count === "number"
        ? { file: snapshot.lastExport.file, count: snapshot.lastExport.count }
        : undefined

      state = {
        nextId,
        notes,
        ...(lastExport ? { lastExport } : {}),
      }
    },
  }
}

if (typeof window !== "undefined") {
  window.__surface = createNotesSurface(() => window.__surfaceHost)
}
