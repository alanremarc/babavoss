// Spec for the wire contracts: constants, type guards, and compile-time shape checks

import { describe, expect, it } from "bun:test"
import {
  APPEARANCE_MODES,
  DEFAULT_SETTINGS,
  EVENT_KINDS,
  HOST_CALL_NAMES,
  SESSION_STATUSES,
  SNAPSHOT_REASONS,
  isAppearanceMode,
  isEventKind,
  isHostCallName,
  isSessionStatus,
} from "./index.ts"
import type {
  ActRefusal,
  ActResult,
  ActSuccess,
  AppearanceMode,
  ConflictResponse,
  ErrorCode,
  EventKind,
  HostCallName,
  SSEGlobalEvent,
  SessionStatus,
  SessionView,
  SnapshotReason,
  ViewDiff,
  ViewResponse,
} from "./index.ts"

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Expect<T extends true> = T

// Checked by tsc, not at runtime: a changed contract fails to compile here.
export type ContractChecks = [
  Expect<Equal<HostCallName, "host.fs.read" | "host.fs.write" | "host.fs.watch" | "host.exec" | "host.net">>,
  Expect<Equal<SessionStatus, "idle" | "active" | "error">>,
  Expect<Equal<SnapshotReason, "reset" | "undo" | "migration">>,
  Expect<Equal<EventKind, "view" | "act" | "call" | "vm">>,
  Expect<Equal<AppearanceMode, "system" | "light" | "dark">>,
  Expect<Equal<Extract<ActResult, { ok: true }>, ActSuccess>>,
  Expect<Equal<Extract<ActResult, { ok: false }>, ActRefusal>>,
  Expect<Equal<ActRefusal["status"], 422>>,
  Expect<Equal<ConflictResponse["status"], 409>>,
  Expect<Equal<ConflictResponse["code"], Extract<ErrorCode, "E_CONFLICT">>>,
  Expect<Equal<ViewResponse["view"], SessionView>>,
  Expect<Equal<ViewResponse["diff"], ViewDiff | undefined>>,
  // Only the title may be missing from a diff.
  Expect<Equal<{ [K in keyof ViewDiff]-?: undefined extends ViewDiff[K] ? K : never }[keyof ViewDiff], "titleChanged">>,
  Expect<Equal<SSEGlobalEvent["type"], "sessions_changed" | "skills_changed" | "settings_changed" | "audit_appended">>,
]

describe("constants", () => {
  it("lists the canonical wire values", () => {
    expect(HOST_CALL_NAMES).toEqual(["host.fs.read", "host.fs.write", "host.fs.watch", "host.exec", "host.net"])
    expect(SESSION_STATUSES).toEqual(["idle", "active", "error"])
    expect(SNAPSHOT_REASONS).toEqual(["reset", "undo", "migration"])
    expect(EVENT_KINDS).toEqual(["view", "act", "call", "vm"])
    expect(APPEARANCE_MODES).toEqual(["system", "light", "dark"])
  })

  it("starts with the system appearance and a visible bar", () => {
    expect(DEFAULT_SETTINGS).toEqual({ appearance: "system", showStrip: true })
  })
})

describe("type guards", () => {
  const guards = [
    { name: "isHostCallName", guard: isHostCallName, values: HOST_CALL_NAMES },
    { name: "isSessionStatus", guard: isSessionStatus, values: SESSION_STATUSES },
    { name: "isEventKind", guard: isEventKind, values: EVENT_KINDS },
    { name: "isAppearanceMode", guard: isAppearanceMode, values: APPEARANCE_MODES },
  ]

  for (const { name, guard, values } of guards) {
    it(`${name} accepts its own values and nothing else`, () => {
      for (const value of values) expect(guard(value)).toBe(true)
      const foreign = [
        "",
        "unknown",
        "toString",
        "length",
        values[0].toUpperCase(),
        0,
        null,
        undefined,
        {},
        [values[0]],
      ]
      for (const value of foreign) expect(guard(value)).toBe(false)
    })
  }
})
