// A test program, not an example of a baba: its own notes, notes shared through blueprint state, and a few host calls

import type { ActContext, ActResult, BabaProgram, BabaView, HostBlueprintClient, HostCapabilityClient, HostErrorShape } from "../../../sdk/contracts/index.ts"

interface NotesState {
  notes: string[]
  picked: number | null
  /** The note added last, here or to the shared ones. */
  last: string | null
  tree: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : []
}

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function refusal(reason: string): ActResult {
  return { ok: false, status: 422, reason }
}

/** The notes every baba of this skill in the home shares: read when they changed, and written back whole. */
function createSharedNotes(getClient: () => HostBlueprintClient | undefined) {
  let notes: string[] = []
  let version = ""
  let problem: string | null = null
  let watching = false
  let outdated = true

  async function pull(retry = false): Promise<void> {
    const client = getClient()

    if (!client || !(outdated || (retry && problem))) {
      return
    }
    outdated = false
    try {
      if (!watching) {
        await client.watch((change) => {
          outdated ||= problem !== null || change.version !== version
        })
        watching = true
      }
      const next = await client.read()

      if (next.state !== null && !isRecord(next.state)) {
        throw new Error("the blueprint state of notes holds no notes")
      }
      notes = next.state === null ? [] : texts(next.state.notes)
      version = next.version
      problem = null
    } catch (err) {
      problem = reasonOf(err) // the last notes that could be read stay
    }
  }

  async function add(text: string): Promise<ActResult | null> {
    const client = getClient()

    if (!client) {
      return refusal("this host keeps no blueprint state")
    }
    for (let attempt = 1; ; attempt += 1) {
      await pull(true)
      if (problem) {
        return refusal(problem)
      }
      const next = [...notes, text]

      try {
        version = (await client.write({ state: { notes: next }, version })).version
        notes = next

        return null
      } catch (err) {
        const stale = err instanceof Error && (err as { shape?: HostErrorShape }).shape?.code === "E_STALE"

        if (!stale || attempt === 2) {
          return refusal(reasonOf(err))
        }
        outdated = true
      }
    }
  }

  return {
    get notes(): readonly string[] {
      return notes
    },
    get problem(): string | null {
      return problem
    },
    pull,
    add,
  }
}

export function createNotesBlueprint(host?: HostCapabilityClient): BabaProgram {
  const empty = (): NotesState => ({ notes: [], picked: null, last: null, tree: null })
  let state = empty()
  const getHost = (): HostCapabilityClient | undefined => host ?? (typeof window !== "undefined" ? window.__babaHost : undefined)
  const shared = createSharedNotes(() => getHost()?.blueprint)

  return {
    async view(route: string): Promise<BabaView> {
      await shared.pull()
      const one = /^\/own\/(\d+)$/.exec(route)

      if (one) {
        const text = state.notes[Number(one[1]) - 1]

        return { route, title: text ?? "No such note", facts: text === undefined ? { found: false } : { text }, actions: [] }
      }

      return {
        route: "/",
        title: `Notes (${state.notes.length + shared.notes.length})`,
        facts: {
          own: state.notes,
          shared: shared.notes,
          picked: state.picked,
          ...(state.tree ? { tree: state.tree } : {}),
          ...(shared.problem ? { problem: `Shared notes cannot be read: ${shared.problem}` } : {}),
        },
        actions: [
          {
            name: "add",
            description: "Add a note: own is kept by this baba, shared by every baba of this skill in the home",
            params: {
              text: { type: "string", required: true, description: "What the note says" },
              to: { type: "string", description: "own (default) or shared" },
            },
          },
          { name: "pick", description: "Mark one of the own notes", params: { n: { type: "number", required: true, description: "Its number, from 1" } } },
          { name: "where", description: "Read which commit and branch the home is on" },
        ],
        links: state.notes.map((_, i) => `/own/${i + 1}`),
      }
    },

    async act(action: string, payload?: unknown, _context?: ActContext): Promise<ActResult> {
      const data = isRecord(payload) ? payload : {}

      if (action === "add") {
        const text = typeof data.text === "string" ? data.text.trim() : ""

        if (!text) {
          return refusal("text is required")
        }
        if (data.to === "shared") {
          const refused = await shared.add(text)

          if (refused) {
            return refused
          }
        } else if (data.to === undefined || data.to === "own") {
          state.notes.push(text)
        } else {
          return refusal(`to is "own" or "shared", not "${String(data.to)}"`)
        }
        state.last = text

        return { ok: true, summary: `added "${text}"` }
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
        const bridge = getHost()

        if (!bridge) {
          return refusal("host.exec unavailable")
        }
        const git = (...args: string[]) => bridge.exec({ command: "git", args, label: "Read git state", kind: "read" })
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

    load(snapshot: unknown): void {
      state = isRecord(snapshot)
        ? {
            notes: texts(snapshot.notes),
            picked: typeof snapshot.picked === "number" ? snapshot.picked : null,
            last: typeof snapshot.last === "string" ? snapshot.last : null,
            tree: typeof snapshot.tree === "string" ? snapshot.tree : null,
          }
        : empty()
    },
  }
}

if (typeof window !== "undefined") {
  window.__baba = createNotesBlueprint()
}
