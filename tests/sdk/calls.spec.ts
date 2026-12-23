// Unit specs for host call control precedence and for telling a refused call from a failed one

import { describe, expect, it } from "bun:test"
import type { ErrorCode } from "../../sdk/contracts/index.ts"
import { hostRefusal, isNamedCall, resolveCallControl } from "../../sdk/core/calls.ts"

function hostError(code: ErrorCode, message: string): Error {
  return Object.assign(new Error(message), { shape: { code, message } })
}

describe("isNamedCall", () => {
  it("needs the label and the host call to match one entry", () => {
    const named = [{ call: "host.net", label: "Post", kind: "send" }] as const

    expect(isNamedCall(named, "host.net", "Post")).toBe(true)
    expect(isNamedCall(named, "host.exec", "Post")).toBe(false)
    expect(isNamedCall(named, "host.net", undefined)).toBe(false)
    expect(isNamedCall(undefined, "host.net", "Post")).toBe(false)
    expect(isNamedCall(undefined, "host.blueprint.write", undefined)).toBe(true)
  })
})

describe("resolveCallControl", () => {
  it("asks only for an agent's send by default", () => {
    expect(resolveCallControl(undefined, { kind: "send" }, "agent")).toBe("ask")
    expect(resolveCallControl(undefined, { kind: "send" }, "person")).toBe("auto")
    expect(resolveCallControl(undefined, { kind: "run" }, "agent")).toBe("auto")
    expect(resolveCallControl(undefined, {}, "agent")).toBe("auto")
  })

  it("lets a label beat its kind, separately per cause", () => {
    const controls = { kinds: { send: { agent: "off", person: "ask" } }, labels: { "Post comment": { agent: "auto" } } } as const
    const call = { label: "Post comment", kind: "send" } as const

    expect(resolveCallControl(controls, call, "agent")).toBe("auto")
    expect(resolveCallControl(controls, call, "person")).toBe("ask")
    expect(resolveCallControl(controls, { kind: "send" }, "agent")).toBe("off")
  })
})

describe("hostRefusal", () => {
  it("returns the message of a refused call and null for any other error", () => {
    expect(hostRefusal(hostError("E_DECLINED", "The person declined it"))).toBe("The person declined it")
    expect(hostRefusal(hostError("E_OFF", "Turned off"))).toBe("Turned off")
    expect(hostRefusal(new Error("no such file"))).toBeNull()
  })
})
