// Pure PageRegistry state machine (keyed by pageId), headless-to-browser promotion, and notice queue

import type {
  PageNotice,
  PageNoticeKind,
  PageRuntimeKind,
  PageSnapshot,
  PageState,
  PageTransitionEffect,
  PageTransitionReason,
} from "../contracts/index.ts"

interface PageRecord {
  readonly pageId: string
  readonly skill: string
  projectDir: string
  state: PageState
  leaderClientId: string | null
  followerClientIds: string[]
  gen: number
  route: string
  readonly createdAt: string
  updatedAt: string
}

export interface BrowserConnectResult {
  readonly assignedRole: "leader" | "follower"
  readonly effect: PageTransitionEffect | null
  readonly snapshot: PageSnapshot
}

export interface DisconnectResult {
  readonly effect: PageTransitionEffect | null
  readonly snapshot: PageSnapshot | null
}

export class PageRegistry {
  private readonly pages = new Map<string, PageRecord>()
  private readonly notices: PageNotice[] = []
  private readonly now: () => string

  constructor(now: () => string = () => new Date().toISOString()) {
    this.now = now
  }

  private toRuntime(state: PageState): PageRuntimeKind {
    if (state === "BROWSER") {
      return "browser"
    }
    if (state === "HEADLESS") {
      return "headless"
    }

    return "closed"
  }

  private toSnapshot(record: PageRecord): PageSnapshot {
    return {
      pageId: record.pageId,
      skill: record.skill,
      projectDir: record.projectDir,
      state: record.state,
      runtime: this.toRuntime(record.state),
      leaderClientId: record.leaderClientId,
      followerClientIds: [...record.followerClientIds],
      gen: record.gen,
      route: record.route,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    }
  }

  private pushNotice(pageId: string, skill: string, kind: PageNoticeKind): void {
    this.notices.push({ kind, pageId, skill, at: this.now() })
  }

  register(pageId: string, skill: string, projectDir: string, initialGen = 0): PageSnapshot {
    const existing = this.pages.get(pageId)

    if (existing) {
      if (projectDir) {
        existing.projectDir = projectDir
      }

      return this.toSnapshot(existing)
    }

    const ts = this.now()
    const created: PageRecord = {
      pageId,
      skill,
      projectDir,
      state: "CLOSED",
      leaderClientId: null,
      followerClientIds: [],
      gen: initialGen,
      route: "/",
      createdAt: ts,
      updatedAt: ts,
    }
    this.pages.set(pageId, created)

    return this.toSnapshot(created)
  }

  get(pageId: string): PageSnapshot | null {
    const record = this.pages.get(pageId)

    return record ? this.toSnapshot(record) : null
  }

  list(includeClosed = false): readonly PageSnapshot[] {
    const out: PageSnapshot[] = []

    for (const record of this.pages.values()) {
      if (includeClosed || record.state !== "CLOSED") {
        out.push(this.toSnapshot(record))
      }
    }

    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.pageId.localeCompare(b.pageId))
  }

  findBySkill(skill: string, includeClosed = false): readonly PageSnapshot[] {
    return this.list(includeClosed).filter((p) => p.skill === skill)
  }

  setGen(pageId: string, gen: number): void {
    const record = this.pages.get(pageId)

    if (record) {
      record.gen = gen
      record.updatedAt = this.now()
    }
  }

  advanceGen(pageId: string): number {
    const record = this.pages.get(pageId)

    if (!record) {
      throw new Error(`Unknown pageId: ${pageId}`)
    }
    record.gen += 1
    record.updatedAt = this.now()

    return record.gen
  }

  setRoute(pageId: string, route: string): void {
    const record = this.pages.get(pageId)

    if (record) {
      record.route = route
      record.updatedAt = this.now()
    }
  }

  wakeHeadless(pageId: string, clientId: string): { effect: PageTransitionEffect | null; snapshot: PageSnapshot } {
    const record = this.pages.get(pageId)

    if (!record) {
      throw new Error(`Unknown pageId: ${pageId}`)
    }

    if (record.state !== "CLOSED") {
      return { effect: null, snapshot: this.toSnapshot(record) }
    }

    const from = record.state
    record.state = "HEADLESS"
    record.leaderClientId = clientId
    record.followerClientIds = []
    record.updatedAt = this.now()

    const effect: PageTransitionEffect = {
      from,
      to: "HEADLESS",
      reason: "open_headless",
      promoteClientId: clientId,
    }

    return { effect, snapshot: this.toSnapshot(record) }
  }

  connectBrowser(
    pageId: string,
    clientId: string,
    steal = false,
    notifyPerson = true,
  ): BrowserConnectResult {
    const record = this.pages.get(pageId)

    if (!record) {
      throw new Error(`Unknown pageId: ${pageId}`)
    }

    if (record.state === "CLOSED") {
      record.state = "BROWSER"
      record.leaderClientId = clientId
      record.followerClientIds = []
      record.updatedAt = this.now()
      if (notifyPerson) {
        this.pushNotice(pageId, record.skill, "opened_by_person")
      }

      return {
        assignedRole: "leader",
        effect: {
          from: "CLOSED",
          to: "BROWSER",
          reason: "open_browser",
          promoteClientId: clientId,
          ...(notifyPerson ? { notice: "opened_by_person" as const } : {}),
        },
        snapshot: this.toSnapshot(record),
      }
    }

    if (record.state === "HEADLESS") {
      const priorHeadless = record.leaderClientId
      record.state = "BROWSER"
      record.leaderClientId = clientId
      record.followerClientIds = []
      record.updatedAt = this.now()
      if (notifyPerson) {
        this.pushNotice(pageId, record.skill, "opened_by_person")
      }

      return {
        assignedRole: "leader",
        effect: {
          from: "HEADLESS",
          to: "BROWSER",
          reason: "promote_browser",
          drainHeadless: true,
          stopHeadless: true,
          ...(priorHeadless ? { demoteClientId: priorHeadless } : {}),
          promoteClientId: clientId,
          ...(notifyPerson ? { notice: "opened_by_person" as const } : {}),
        },
        snapshot: this.toSnapshot(record),
      }
    }

    if (record.leaderClientId === clientId) {
      return {
        assignedRole: "leader",
        effect: null,
        snapshot: this.toSnapshot(record),
      }
    }

    if (steal && record.leaderClientId) {
      const priorLeader = record.leaderClientId
      record.followerClientIds = record.followerClientIds.filter((id) => id !== clientId)
      if (!record.followerClientIds.includes(priorLeader)) {
        record.followerClientIds.push(priorLeader)
      }
      record.leaderClientId = clientId
      record.updatedAt = this.now()

      return {
        assignedRole: "leader",
        effect: {
          from: "BROWSER",
          to: "BROWSER",
          reason: "tab_steal",
          demoteClientId: priorLeader,
          promoteClientId: clientId,
        },
        snapshot: this.toSnapshot(record),
      }
    }

    if (!record.followerClientIds.includes(clientId)) {
      record.followerClientIds.push(clientId)
    }

    return {
      assignedRole: "follower",
      effect: null,
      snapshot: this.toSnapshot(record),
    }
  }

  disconnectClient(
    pageId: string,
    clientId: string,
    reason: PageTransitionReason = "tab_close",
    notifyPerson = true,
  ): DisconnectResult {
    const record = this.pages.get(pageId)

    if (!record) {
      return { effect: null, snapshot: null }
    }

    if (record.followerClientIds.includes(clientId)) {
      record.followerClientIds = record.followerClientIds.filter((id) => id !== clientId)

      return { effect: null, snapshot: this.toSnapshot(record) }
    }

    if (record.leaderClientId !== clientId) {
      return { effect: null, snapshot: this.toSnapshot(record) }
    }

    if (record.state === "HEADLESS") {
      record.state = "CLOSED"
      record.leaderClientId = null
      record.updatedAt = this.now()

      return {
        effect: {
          from: "HEADLESS",
          to: "CLOSED",
          reason: reason === "tab_close" ? "idle_evict" : reason,
        },
        snapshot: this.toSnapshot(record),
      }
    }

    if (record.state === "BROWSER") {
      const nextLeader = record.followerClientIds.shift()

      if (nextLeader) {
        record.leaderClientId = nextLeader
        record.updatedAt = this.now()

        return {
          effect: {
            from: "BROWSER",
            to: "BROWSER",
            reason: "tab_close",
            promoteClientId: nextLeader,
          },
          snapshot: this.toSnapshot(record),
        }
      }

      record.state = "CLOSED"
      record.leaderClientId = null
      record.updatedAt = this.now()
      if (notifyPerson && reason === "tab_close") {
        this.pushNotice(pageId, record.skill, "closed_by_person")
      }

      return {
        effect: {
          from: "BROWSER",
          to: "CLOSED",
          reason,
          ...(notifyPerson && reason === "tab_close" ? { notice: "closed_by_person" as const } : {}),
        },
        snapshot: this.toSnapshot(record),
      }
    }

    return { effect: null, snapshot: this.toSnapshot(record) }
  }

  closePage(pageId: string, reason: PageTransitionReason = "close"): DisconnectResult {
    const record = this.pages.get(pageId)

    if (!record) {
      return { effect: null, snapshot: null }
    }

    if (record.state === "CLOSED") {
      return { effect: null, snapshot: this.toSnapshot(record) }
    }

    const from = record.state
    record.state = "CLOSED"
    record.leaderClientId = null
    record.followerClientIds = []
    record.updatedAt = this.now()

    return {
      effect: {
        from,
        to: "CLOSED",
        reason,
        ...(from === "HEADLESS" ? { stopHeadless: true } : {}),
      },
      snapshot: this.toSnapshot(record),
    }
  }

  noteReload(pageId: string): PageSnapshot | null {
    const record = this.pages.get(pageId)

    if (!record) {
      return null
    }
    record.updatedAt = this.now()
    this.pushNotice(pageId, record.skill, "reloaded")

    return this.toSnapshot(record)
  }

  remove(pageId: string): boolean {
    return this.pages.delete(pageId)
  }

  peekNotices(): readonly PageNotice[] {
    return [...this.notices]
  }

  drainNotices(): readonly PageNotice[] {
    if (this.notices.length === 0) {
      return []
    }

    return this.notices.splice(0)
  }
}
