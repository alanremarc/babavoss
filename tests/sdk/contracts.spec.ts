// Smoke spec for Layer 0 pure contract constants

import { describe, expect, it } from "bun:test"
import { CAPABILITY_NAMES, ERROR_CODES } from "../../sdk/contracts/index.ts"

describe("contracts", () => {
  it("exposes all canonical error codes", () => {
    expect(ERROR_CODES.E_CAPABILITY_DENIED).toBe("E_CAPABILITY_DENIED")
    expect(ERROR_CODES.E_STALE_GEN).toBe("E_STALE_GEN")
    expect(ERROR_CODES.E_REFUSED).toBe("E_REFUSED")
    expect(ERROR_CODES.E_HASH_MISMATCH).toBe("E_HASH_MISMATCH")
  })

  it("lists all five host capabilities", () => {
    expect(CAPABILITY_NAMES).toEqual([
      "host.fs.read",
      "host.fs.write",
      "host.fs.watch",
      "host.exec",
      "host.net",
    ])
  })
})
