// Unit specs for surface.json validation and *.localhost Host header routing

import { describe, expect, it } from "bun:test"
import { parseHostHeader, validateManifest } from "../../src/core/index.ts"

describe("manifest and host routing", () => {
  it("validates a well-formed surface.json manifest and rejects invalid ones", () => {
    const valid = validateManifest({
      schemaVersion: 1,
      name: "notes",
      version: "0.1.0",
      description: "Stateful notes",
      entry: "./surface.ts",
      dist: "./dist",
      capabilities: {
        "host.fs.write": { paths: ["$WORKSPACE/notes/**"] },
      },
    })
    expect(valid.ok).toBe(true)

    const invalid = validateManifest({
      schemaVersion: 2,
      name: "Bad_Name",
      version: "",
      description: "",
      entry: "./surface.ts",
      dist: "./dist",
      capabilities: {
        "host.magic": {},
      },
    })
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) {
      expect(invalid.errors.length).toBeGreaterThanOrEqual(4)
    }
  })

  it("parses localhost launcher vs <skill>.<session>.localhost", () => {
    expect(parseHostHeader("localhost:7777")).toEqual({ kind: "launcher" })
    expect(parseHostHeader("127.0.0.1:7777")).toEqual({ kind: "launcher" })
    expect(parseHostHeader("board.main.localhost:7777")).toEqual({
      kind: "skill",
      skill: "board",
      session: "main",
    })
    expect(parseHostHeader("a.b.c.localhost:7777")).toEqual({
      kind: "invalid",
      host: "a.b.c.localhost",
    })
  })
})
