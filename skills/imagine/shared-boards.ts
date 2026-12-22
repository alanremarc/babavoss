// The project's tracked boards: read from blueprint state, followed as others change them, and written back

import type { ActResult, HostBlueprintClient, HostErrorShape } from "../../sdk/contracts/index.ts"
import { isRecord, readBoard } from "./boards.ts"
import { boardKey, type BoardDocument } from "./spatial.ts"

type Boards = Record<string, BoardDocument>

function parseBoards(state: unknown): Boards {
  if (state === null) {
    return {}
  }
  if (!isRecord(state) || !isRecord(state.boards)) {
    throw new Error("the blueprint state of imagine holds no boards")
  }

  return Object.fromEntries(
    Object.entries(state.boards).map(([slug, raw]) => {
      const board = readBoard(raw, "tracked", slug)

      if (!board) {
        throw new Error(`the tracked board "${slug}" is not a board`)
      }

      return [boardKey("tracked", slug), board]
    }),
  )
}

function formatBoards(boards: Boards): unknown {
  return { boards: Object.fromEntries(Object.values(boards).map(({ source: _source, slug, ...content }) => [slug, content])) }
}

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function isStale(err: unknown): boolean {
  return err instanceof Error && (err as { shape?: HostErrorShape }).shape?.code === "E_STALE"
}

function refusal(reason: string): ActResult {
  return { ok: false, status: 422, reason }
}

export function createSharedBoards(getClient: () => HostBlueprintClient | undefined) {
  let boards: Boards = {}
  let version = ""
  let problem: string | null = null
  let watching = false
  let outdated = true
  let reading: Promise<void> | undefined

  async function read(client: HostBlueprintClient): Promise<void> {
    outdated = false
    try {
      if (!watching) {
        await client.watch((change) => {
          outdated ||= problem !== null || change.version !== version
        })
        watching = true
      }
      const next = await client.read()
      boards = parseBoards(next.state)
      version = next.version
      problem = null
    } catch (err) {
      problem = reasonOf(err) // the last boards that could be read stay
    }
  }

  /** Reads the boards when they changed since the last time. `retry` also asks again after a failure. */
  async function pull(retry = false): Promise<void> {
    const client = getClient()

    if (client && (reading || outdated || (retry && problem))) {
      reading ??= read(client).finally(() => {
        reading = undefined
      })
      await reading
    }
  }

  /** Runs `edit` on a copy of the boards and writes the result. If somebody wrote meanwhile, it runs once more on theirs. */
  async function update(edit: (boards: Boards) => ActResult): Promise<ActResult> {
    const client = getClient()

    if (!client) {
      return refusal("this host keeps no blueprint state, so tracked boards cannot change here")
    }
    for (let attempt = 1; ; attempt += 1) {
      await pull(true)
      if (problem) {
        return refusal(problem)
      }
      const next = JSON.parse(JSON.stringify(boards)) as Boards
      const result = edit(next)

      if (!result.ok) {
        return result
      }
      try {
        version = (await client.write({ state: formatBoards(next), version })).version
        boards = next

        return result
      } catch (err) {
        if (!isStale(err) || attempt === 2) {
          return refusal(reasonOf(err))
        }
        outdated = true
      }
    }
  }

  return {
    get boards(): Readonly<Boards> {
      return boards
    },
    get problem(): string | null {
      return problem
    },
    pull,
    update,
  }
}
