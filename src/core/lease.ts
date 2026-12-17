// Pure Single Active Leader Lease state machine and human-first session notice queue

import type {
  LeaseOwnerKind,
  LeaseReason,
  LeaseState,
  LeaseTransitionEffect,
  SessionNotice,
  SessionNoticeKind,
  SkillLeaseSnapshot,
} from "../contracts/index.ts"

interface SlotRecord {
  readonly session: string
  readonly skill: string
  state: LeaseState
  leaderClientId: string | null
  followerClientIds: string[]
  gen: number
}

export interface BrowserConnectResult {
  readonly assignedRole: "leader" | "follower"
  readonly effect: LeaseTransitionEffect | null
  readonly snapshot: SkillLeaseSnapshot
}

export interface DisconnectResult {
  readonly effect: LeaseTransitionEffect | null
  readonly snapshot: SkillLeaseSnapshot
}

export class LeaseManager {
  private readonly slots = new Map<string, SlotRecord>()
  private readonly notices = new Map<string, SessionNotice[]>()
  private readonly now: () => string

  constructor(now: () => string = () => new Date().toISOString()) {
    this.now = now
  }

  private key(session: string, skill: string): string {
    return `${session}\0${skill}`
  }

  private getOrCreate(session: string, skill: string): SlotRecord {
    const k = this.key(session, skill)
    const existing = this.slots.get(k)

    if (existing) {
      return existing
    }

    const created: SlotRecord = {
      session,
      skill,
      state: "IDLE",
      leaderClientId: null,
      followerClientIds: [],
      gen: 0,
    }
    this.slots.set(k, created)

    return created
  }

  private pushNotice(session: string, skill: string, kind: SessionNoticeKind): void {
    const list = this.notices.get(session) ?? []
    list.push({ kind, skill, session, at: this.now() })
    this.notices.set(session, list)
  }

  private toOwner(state: LeaseState): LeaseOwnerKind {
    if (state === "BROWSER_LEADER") {
      return "browser"
    }
    if (state === "HEADLESS_LEADER") {
      return "headless"
    }

    return "idle"
  }

  private toSnapshot(slot: SlotRecord): SkillLeaseSnapshot {
    return {
      session: slot.session,
      skill: slot.skill,
      state: slot.state,
      owner: this.toOwner(slot.state),
      leaderClientId: slot.leaderClientId,
      followerClientIds: [...slot.followerClientIds],
      gen: slot.gen,
    }
  }

  getSnapshot(session: string, skill: string): SkillLeaseSnapshot {
    return this.toSnapshot(this.getOrCreate(session, skill))
  }

  listSession(session: string): readonly SkillLeaseSnapshot[] {
    const result: SkillLeaseSnapshot[] = []

    for (const slot of this.slots.values()) {
      if (slot.session === session) {
        result.push(this.toSnapshot(slot))
      }
    }

    return result
  }

  setGen(session: string, skill: string, gen: number): void {
    const slot = this.getOrCreate(session, skill)
    slot.gen = gen
  }

  advanceGen(session: string, skill: string): number {
    const slot = this.getOrCreate(session, skill)
    slot.gen += 1

    return slot.gen
  }

  wakeHeadless(session: string, skill: string, clientId: string): { effect: LeaseTransitionEffect | null; snapshot: SkillLeaseSnapshot } {
    const slot = this.getOrCreate(session, skill)

    if (slot.state !== "IDLE") {
      return { effect: null, snapshot: this.toSnapshot(slot) }
    }

    const from = slot.state
    slot.state = "HEADLESS_LEADER"
    slot.leaderClientId = clientId
    slot.followerClientIds = []

    const effect: LeaseTransitionEffect = {
      from,
      to: "HEADLESS_LEADER",
      reason: "cli_wake",
      promoteClientId: clientId,
    }

    return { effect, snapshot: this.toSnapshot(slot) }
  }

  connectBrowser(session: string, skill: string, clientId: string, steal = false): BrowserConnectResult {
    const slot = this.getOrCreate(session, skill)

    if (slot.state === "IDLE") {
      slot.state = "BROWSER_LEADER"
      slot.leaderClientId = clientId
      slot.followerClientIds = []
      this.pushNotice(session, skill, "opened_by_person")

      return {
        assignedRole: "leader",
        effect: {
          from: "IDLE",
          to: "BROWSER_LEADER",
          reason: "tab_open",
          promoteClientId: clientId,
          notice: "opened_by_person",
        },
        snapshot: this.toSnapshot(slot),
      }
    }

    if (slot.state === "HEADLESS_LEADER") {
      const priorHeadless = slot.leaderClientId
      slot.state = "BROWSER_LEADER"
      slot.leaderClientId = clientId
      slot.followerClientIds = []
      this.pushNotice(session, skill, "opened_by_person")

      return {
        assignedRole: "leader",
        effect: {
          from: "HEADLESS_LEADER",
          to: "BROWSER_LEADER",
          reason: "tab_open",
          drainHeadless: true,
          stopHeadless: true,
          ...(priorHeadless ? { demoteClientId: priorHeadless } : {}),
          promoteClientId: clientId,
          notice: "opened_by_person",
        },
        snapshot: this.toSnapshot(slot),
      }
    }

    if (slot.leaderClientId === clientId) {
      return {
        assignedRole: "leader",
        effect: null,
        snapshot: this.toSnapshot(slot),
      }
    }

    if (steal && slot.leaderClientId) {
      const priorLeader = slot.leaderClientId
      slot.followerClientIds = slot.followerClientIds.filter((id) => id !== clientId)
      if (!slot.followerClientIds.includes(priorLeader)) {
        slot.followerClientIds.push(priorLeader)
      }
      slot.leaderClientId = clientId

      return {
        assignedRole: "leader",
        effect: {
          from: "BROWSER_LEADER",
          to: "BROWSER_LEADER",
          reason: "tab_steal",
          demoteClientId: priorLeader,
          promoteClientId: clientId,
        },
        snapshot: this.toSnapshot(slot),
      }
    }

    if (!slot.followerClientIds.includes(clientId)) {
      slot.followerClientIds.push(clientId)
    }

    return {
      assignedRole: "follower",
      effect: {
        from: "BROWSER_LEADER",
        to: "BROWSER_FOLLOWER",
        reason: "tab_open",
      },
      snapshot: this.toSnapshot(slot),
    }
  }

  disconnectClient(
    session: string,
    skill: string,
    clientId: string,
    reason: LeaseReason = "tab_close",
  ): DisconnectResult {
    const slot = this.getOrCreate(session, skill)

    if (slot.followerClientIds.includes(clientId)) {
      slot.followerClientIds = slot.followerClientIds.filter((id) => id !== clientId)

      return { effect: null, snapshot: this.toSnapshot(slot) }
    }

    if (slot.leaderClientId !== clientId) {
      return { effect: null, snapshot: this.toSnapshot(slot) }
    }

    if (slot.state === "HEADLESS_LEADER") {
      slot.state = "IDLE"
      slot.leaderClientId = null

      return {
        effect: {
          from: "HEADLESS_LEADER",
          to: "IDLE",
          reason: reason === "tab_close" ? "idle_evict" : reason,
        },
        snapshot: this.toSnapshot(slot),
      }
    }

    if (slot.state === "BROWSER_LEADER") {
      const nextLeader = slot.followerClientIds.shift()

      if (nextLeader) {
        slot.leaderClientId = nextLeader

        return {
          effect: {
            from: "BROWSER_LEADER",
            to: "BROWSER_LEADER",
            reason: "tab_close",
            promoteClientId: nextLeader,
          },
          snapshot: this.toSnapshot(slot),
        }
      }

      slot.state = "IDLE"
      slot.leaderClientId = null
      this.pushNotice(session, skill, "closed_by_person")

      return {
        effect: {
          from: "BROWSER_LEADER",
          to: "IDLE",
          reason: "tab_close",
          notice: "closed_by_person",
        },
        snapshot: this.toSnapshot(slot),
      }
    }

    return { effect: null, snapshot: this.toSnapshot(slot) }
  }

  evictHeadless(session: string, skill: string, reason: LeaseReason = "idle_evict"): DisconnectResult {
    const slot = this.getOrCreate(session, skill)

    if (slot.state !== "HEADLESS_LEADER") {
      return { effect: null, snapshot: this.toSnapshot(slot) }
    }

    slot.state = "IDLE"
    slot.leaderClientId = null

    return {
      effect: {
        from: "HEADLESS_LEADER",
        to: "IDLE",
        reason,
        stopHeadless: true,
      },
      snapshot: this.toSnapshot(slot),
    }
  }

  peekNotices(session: string): readonly SessionNotice[] {
    return [...(this.notices.get(session) ?? [])]
  }

  drainNotices(session: string): readonly SessionNotice[] {
    const pending = this.notices.get(session)

    if (!pending || pending.length === 0) {
      return []
    }

    this.notices.delete(session)

    return pending
  }
}
