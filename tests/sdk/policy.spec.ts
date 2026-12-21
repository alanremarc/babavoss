// Unit specs for checking host calls against declared capability scopes

import { describe, expect, it } from "bun:test"
import { ERROR_CODES } from "../../sdk/contracts/index.ts"
import type { CapabilityDeclarations } from "../../sdk/contracts/index.ts"
import { evaluateCapability, matchesPathPattern, normalizePosixPath } from "../../sdk/core/index.ts"

const DECLARED: CapabilityDeclarations = {
  "host.fs.read": { paths: ["$WORKSPACE/**"] },
  "host.fs.write": { paths: ["$WORKSPACE/notes/**"] },
  "host.exec": { commands: ["git"], cwd: ["$WORKSPACE"] },
  "host.net": { hosts: ["api.github.com", "*.example.com"] },
}

describe("capability policy evaluator", () => {
  it("normalizes paths and matches workspace globs", () => {
    expect(normalizePosixPath("/work/a/../b/./c.txt")).toBe("/work/b/c.txt")
    expect(matchesPathPattern("/work/notes/today.md", "$WORKSPACE/notes/**", "/work")).toBe(true)
    expect(matchesPathPattern("/work/notes", "$WORKSPACE/notes/**", "/work")).toBe(true)
    expect(matchesPathPattern("/work/secret.env", "$WORKSPACE/notes/**", "/work")).toBe(false)
  })

  it("allows what surface.json declares and nothing else", () => {
    const undeclared = evaluateCapability({
      skill: "notes",
      capability: "host.fs.watch",
      workspaceRoot: "/work",
      declared: DECLARED,
      targetPath: "/work/notes/a.md",
    })
    expect(undeclared.allowed).toBe(false)
    if (!undeclared.allowed) {
      expect(undeclared.code).toBe(ERROR_CODES.E_CAPABILITY_DENIED)
    }

    const declared = evaluateCapability({
      skill: "other",
      capability: "host.fs.read",
      workspaceRoot: "/work",
      declared: DECLARED,
      targetPath: "/work/README.md",
    })
    expect(declared.allowed).toBe(true)
  })

  it("blocks symlink escapes via canonicalTargetPath and path traversal", () => {
    const allowed = evaluateCapability({
      skill: "notes",
      capability: "host.fs.write",
      workspaceRoot: "/work",
      declared: DECLARED,
      targetPath: "/work/notes/item.md",
      canonicalTargetPath: "/work/notes/item.md",
    })
    expect(allowed.allowed).toBe(true)

    const symlinkEscape = evaluateCapability({
      skill: "notes",
      capability: "host.fs.write",
      workspaceRoot: "/work",
      declared: DECLARED,
      targetPath: "/work/notes/link.md",
      canonicalTargetPath: "/etc/passwd",
    })
    expect(symlinkEscape.allowed).toBe(false)

    const traversal = evaluateCapability({
      skill: "notes",
      capability: "host.fs.write",
      workspaceRoot: "/work",
      declared: DECLARED,
      targetPath: "/work/notes/../../etc/hosts",
      canonicalTargetPath: "/etc/hosts",
    })
    expect(traversal.allowed).toBe(false)
  })

  it("enforces exec command allowlist, shell meta rejection, and net host allowlist", () => {
    expect(
      evaluateCapability({
        skill: "notes",
        capability: "host.exec",
        workspaceRoot: "/work",
        declared: DECLARED,
        command: "git",
        cwd: "/work",
        canonicalCwd: "/work",
      }).allowed,
    ).toBe(true)

    expect(
      evaluateCapability({
        skill: "notes",
        capability: "host.exec",
        workspaceRoot: "/work",
        declared: DECLARED,
        command: "git; rm -rf /",
      }).allowed,
    ).toBe(false)

    expect(
      evaluateCapability({
        skill: "notes",
        capability: "host.net",
        workspaceRoot: "/work",
        declared: DECLARED,
        netUrl: "https://sub.example.com/v1/items",
      }).allowed,
    ).toBe(true)

    expect(
      evaluateCapability({
        skill: "notes",
        capability: "host.net",
        workspaceRoot: "/work",
        declared: DECLARED,
        netUrl: "https://evil.org/exfil",
      }).allowed,
    ).toBe(false)
  })
})
