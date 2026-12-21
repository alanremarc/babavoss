// Artifact relay: carries tool calls from a view with no local servers to the installed app window, through the artifact's own database

import { ARTIFACT_TOOLS, type ArtifactTool, type CallArtifactTool } from "./artifact.ts"

/** The part of Claude's `db` capability the relay uses. */
export interface RelaySnapshot {
  readonly id: string
  readonly exists: boolean
  data(): Record<string, unknown> | undefined
}

export interface RelayDocument {
  get(): Promise<RelaySnapshot>
  set(data: Record<string, unknown>): Promise<void>
  delete(): Promise<void>
  acquire(options: { holder: string; ttlMs: number }): Promise<{ acquired: boolean }>
  onSnapshot(next: (snap: RelaySnapshot) => void, error?: (err: unknown) => void): () => void
}

export interface RelayCollection {
  doc(id: string): RelayDocument
  get(): Promise<{ docs: readonly RelaySnapshot[] }>
  onSnapshot(
    next: (snap: { docChanges(): readonly { type: "added" | "modified" | "removed"; doc: RelaySnapshot }[] }) => void,
    error?: (err: unknown) => void,
  ): () => void
}

export interface RelayDb {
  collection(path: string): RelayCollection
}

export const RELAY_PATH = "relay"
/** Only the artifact's owner may ask or answer, even if the artifact is shared later. */
export const RELAY_RULES = [{ path: RELAY_PATH, read: "owner", write: "owner" }] as const

const CALLS = `${RELAY_PATH}/page/calls`
const ANSWERS = `${RELAY_PATH}/page/answers`
// A database document holds 256 KiB, so longer answers travel compressed.
const PLAIN_LIMIT = 60_000
const PACKED_LIMIT = 240_000
// `page_wait` may hold its answer for 25 s; an act may wait for the person to allow it in the app window.
const PATIENCE_MS: Record<ArtifactTool, number> = { page_view: 10_000, page_act: 20_000, page_wait: 32_000 }

function fail(code: string, message: string): Error {
  return Object.assign(new Error(message), { code })
}

async function pack(value: unknown): Promise<Record<string, unknown>> {
  const json = JSON.stringify(value ?? null)

  if (json.length <= PLAIN_LIMIT) {
    return { json }
  }
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let binary = ""
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  }
  const gzip = btoa(binary)

  if (gzip.length > PACKED_LIMIT) {
    throw fail("relay_too_large", "This page is too large to show here; use the app window")
  }

  return { gzip }
}

async function unpack(answer: Record<string, unknown>): Promise<unknown> {
  if (typeof answer.gzip !== "string") {
    return JSON.parse(String(answer.json))
  }
  const bytes = Uint8Array.from(atob(answer.gzip), (char) => char.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))

  return JSON.parse(await new Response(stream).text())
}

/** Asking side: the same `call` the bridge uses, answered by whichever app window is open. */
export function createRelayCall(
  db: RelayDb,
  options: { readonly patienceMs?: Partial<Record<ArtifactTool, number>> } = {},
): CallArtifactTool {
  return async (tool, input) => {
    const patience = options.patienceMs?.[tool] ?? PATIENCE_MS[tool]
    const id = crypto.randomUUID()
    const call = db.collection(CALLS).doc(id)
    const answer = db.collection(ANSWERS).doc(id)
    let stop = (): void => {}
    let timer: ReturnType<typeof setTimeout> | undefined

    try {
      const answered = new Promise<Record<string, unknown>>((resolve, reject) => {
        const read = (snap: RelaySnapshot): boolean => {
          const data = snap.exists ? snap.data() : undefined
          if (data) {
            resolve(data)
          }

          return data !== undefined
        }
        stop = answer.onSnapshot(read, reject)
        timer = setTimeout(() => {
          // A missed push looks like silence, so read once before giving up.
          const silent = fail("relay_silent", "The BabaVoss app window did not answer")
          answer.get().then((snap) => read(snap) || reject(silent), () => reject(silent))
        }, patience)
      })
      // The write below can fail first; its error is the one to report.
      answered.catch(() => {})
      await call.set({ tool, input: JSON.stringify(input), expiresAt: Date.now() + patience })
      const data = await answered

      if (typeof data.code === "string") {
        throw fail(data.code, String(data.message))
      }

      return await unpack(data)
    } finally {
      clearTimeout(timer)
      stop()
      // Withdrawing an unanswered call also keeps an app window that wakes up late from running it.
      void Promise.allSettled([call.delete(), answer.delete()])
    }
  }
}

/** Answering side, for the app window: runs the page's own three tools for this one page and nothing else. */
export function serveRelay(options: {
  readonly db: RelayDb
  readonly pageId: string
  readonly call: CallArtifactTool
  readonly onError?: (err: unknown) => void
}): () => void {
  const { db, pageId, call, onError = console.error } = options
  const calls = db.collection(CALLS)
  const answers = db.collection(ANSWERS)
  const holder = crypto.randomUUID()
  const seen = new Set<string>()

  async function answer(id: string, asked: Record<string, unknown>): Promise<void> {
    const tool = ARTIFACT_TOOLS.find((name) => name === asked.tool)
    const expiresAt = Number(asked.expiresAt)

    if (!tool || !(expiresAt > Date.now())) {
      return
    }
    if (tool === "page_act") {
      // Two app windows may be open: one claims the act, then checks that it was not withdrawn meanwhile.
      const claim = await calls.doc(id).acquire({ holder, ttlMs: 60_000 })
      if (!claim.acquired) {
        return
      }
      if ((await calls.doc(id).get()).data()?.tool !== tool) {
        await calls.doc(id).delete()

        return
      }
    }
    let reply: Record<string, unknown>
    try {
      const input = JSON.parse(String(asked.input)) as Record<string, unknown>
      reply = await pack(await call(tool, { ...input, pageId }))
    } catch (err) {
      const shape = (err ?? {}) as { code?: unknown; message?: unknown }
      reply = { code: String(shape.code ?? "unknown"), message: String(shape.message ?? err) }
    }
    if (expiresAt > Date.now()) {
      await answers.doc(id).set({ ...reply, expiresAt })
    }
  }

  async function sweep(): Promise<void> {
    for (const collection of [calls, answers]) {
      for (const doc of (await collection.get()).docs) {
        if (!(Number(doc.data()?.expiresAt) > Date.now() - 60_000)) {
          await collection.doc(doc.id).delete()
        }
      }
    }
  }

  // A view closed mid-call leaves its documents behind.
  sweep().catch(onError)

  return calls.onSnapshot((snap) => {
    for (const { type, doc } of snap.docChanges()) {
      const asked = doc.data()
      if (type === "removed") {
        seen.delete(doc.id)
      } else if (asked?.tool && !seen.has(doc.id)) {
        seen.add(doc.id)
        answer(doc.id, asked).catch(onError)
      }
    }
  }, onError)
}
