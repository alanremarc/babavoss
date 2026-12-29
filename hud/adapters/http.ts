// HTTP adapter: one typed method for each daemon API call the HUD makes

import type {
  AuditEventsResponse,
  CreateSessionRequest,
  ErrorCode,
  ErrorResponse,
  EventFilter,
  ExportedSession,
  ForkSessionRequest,
  JournalFilter,
  JournalsResponse,
  RenameSessionRequest,
  ServiceActionRequest,
  ServiceStatus,
  SessionSummary,
  SessionsResponse,
  Settings,
  SettingsPatch,
  SkillsResponse,
  StatusResponse,
  UndoSessionRequest,
  WorkdirsResponse,
} from "../contracts/index.ts"

type Fetch = (url: string, init: RequestInit) => Promise<Response>

/** A failure the daemon answered with. `code` is missing when the answer was not the daemon's own. */
export class ApiError extends Error {
  readonly status: number
  readonly code: ErrorCode | undefined

  constructor(message: string, status: number, code?: ErrorCode) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
  }
}

/** Drops fields that are not set, so that the daemon sees no empty filter. */
function queryOf(fields: object): string {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(fields)) {
    if (value !== undefined && value !== "" && value !== false) query.set(name, String(value))
  }
  const text = query.toString()

  return text ? `?${text}` : ""
}

function errorOf(body: unknown, status: number): ApiError {
  if (typeof body === "object" && body !== null && "message" in body && typeof body.message === "string") {
    return new ApiError(body.message, status, (body as Partial<ErrorResponse>).code)
  }

  return new ApiError(`The daemon answered with status ${status}`, status)
}

export class HudApiClient {
  readonly #token: string | undefined
  readonly #fetch: Fetch

  constructor(token?: string, fetcher: Fetch = (url, init) => fetch(url, init)) {
    this.#token = token
    this.#fetch = fetcher
  }

  async #request<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
    signal?: AbortSignal
  ): Promise<T> {
    const response = await this.#fetch(`/__api/${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(this.#token ? { Authorization: `Bearer ${this.#token}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal ? { signal } : {}),
    })
    const text = await response.text()
    let parsed: unknown
    try {
      parsed = text ? JSON.parse(text) : undefined
    } catch {
      throw new ApiError(
        `The daemon answered with something other than JSON (status ${response.status})`,
        response.status
      )
    }
    if (!response.ok) throw errorOf(parsed, response.status)

    return parsed as T
  }

  #session<T>(ref: string, action: string, body: object = {}): Promise<T> {
    return this.#request("POST", `sessions/${encodeURIComponent(ref)}/${action}`, body)
  }

  status(): Promise<StatusResponse> {
    return this.#request("GET", "status")
  }

  applyService(action: ServiceActionRequest["action"]): Promise<ServiceStatus> {
    return this.#request("POST", "service", { action } satisfies ServiceActionRequest)
  }

  settings(): Promise<Settings> {
    return this.#request("GET", "settings")
  }

  patchSettings(patch: SettingsPatch): Promise<Settings> {
    return this.#request("PATCH", "settings", patch)
  }

  /** The skills a session in `workdir` can have. Without one, only the installed skills. */
  skills(workdir?: string): Promise<SkillsResponse> {
    return this.#request("GET", `skills${queryOf({ workdir })}`)
  }

  /** The workdirs of sessions, and `include` when it is a directory. */
  workdirs(include?: string): Promise<WorkdirsResponse> {
    return this.#request("GET", `workdirs${queryOf({ include })}`)
  }

  sessions(): Promise<SessionsResponse> {
    return this.#request("GET", "sessions")
  }

  /** Full-text search over names, titles, state, and skills. */
  searchSessions(query: string, signal?: AbortSignal): Promise<SessionsResponse> {
    return this.#request("GET", `sessions${queryOf({ q: query })}`, undefined, signal)
  }

  createSession(request: CreateSessionRequest): Promise<SessionSummary> {
    return this.#request("POST", "sessions", request)
  }

  renameSession(ref: string, name: string): Promise<SessionSummary> {
    return this.#session(ref, "rename", { name } satisfies RenameSessionRequest)
  }

  forkSession(ref: string, request: ForkSessionRequest = {}): Promise<SessionSummary> {
    return this.#session(ref, "fork", request)
  }

  undoSession(ref: string, request: UndoSessionRequest = {}): Promise<SessionSummary> {
    return this.#session(ref, "undo", request)
  }

  resetSession(ref: string): Promise<SessionSummary> {
    return this.#session(ref, "reset")
  }

  /** Ends the session's VM and boots a new one. Fails with the reason when that VM cannot boot. */
  reloadSession(ref: string): Promise<SessionSummary> {
    return this.#session(ref, "reload")
  }

  /** Puts the session away, with all it has. */
  closeSession(ref: string): Promise<SessionSummary> {
    return this.#session(ref, "close")
  }

  openSession(ref: string): Promise<SessionSummary> {
    return this.#session(ref, "open")
  }

  /** Hides the session. `restoreSession` brings it back, as long as the daemon keeps it. */
  async deleteSession(ref: string): Promise<void> {
    await this.#request("DELETE", `sessions/${encodeURIComponent(ref)}`)
  }

  /** Its name is another one when a new session has taken the old. */
  restoreSession(sessionId: string): Promise<SessionSummary> {
    return this.#session(sessionId, "restore")
  }

  exportSession(ref: string): Promise<ExportedSession> {
    return this.#request("GET", `sessions/${encodeURIComponent(ref)}/export`)
  }

  auditEvents(filter: EventFilter = {}): Promise<AuditEventsResponse> {
    return this.#request("GET", `audit/events${queryOf(filter)}`)
  }

  journals(filter: JournalFilter = {}): Promise<JournalsResponse> {
    return this.#request("GET", `journals${queryOf(filter)}`)
  }
}
