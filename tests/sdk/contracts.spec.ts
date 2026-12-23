// Smoke spec for Layer 0 pure contract constants

import { describe, expect, it } from "bun:test"
import { HOST_CALL_NAMES, ERROR_CODES } from "../../sdk/contracts/index.ts"

describe("contracts", () => {
  it("exposes all canonical error codes", () => {
    expect(ERROR_CODES.E_NOT_DECLARED).toBe("E_NOT_DECLARED")
    expect(ERROR_CODES.E_RUNS_ELSEWHERE).toBe("E_RUNS_ELSEWHERE")
    expect(ERROR_CODES.E_PROGRAM_FAILED).toBe("E_PROGRAM_FAILED")
    expect(ERROR_CODES.E_STALE).toBe("E_STALE")
    expect(ERROR_CODES.E_BROKEN_STATE).toBe("E_BROKEN_STATE")
  })

  it("lists every host call", () => {
    expect(HOST_CALL_NAMES).toEqual([
      "host.fs.read",
      "host.fs.write",
      "host.fs.watch",
      "host.exec",
      "host.net",
      "host.blueprint.read",
      "host.blueprint.write",
      "host.blueprint.watch",
    ])
  })
})
