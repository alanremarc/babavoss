// Unit specs for default-deny capability policy evaluation and SHA-256 pinning

import { describe, expect, it } from "bun:test"
import { ERROR_CODES } from "../../sdk/contracts/index.ts"
import type { CapabilityDeclarations, PermissionStoreData } from "../../sdk/contracts/index.ts"
import { evaluateCapability, matchesPathPattern, normalizePosixPath } from "../../sdk/core/index.ts"

const DECLARED: CapabilityDeclarations = {
  "host.fs.read": { paths: ["$WORKSPACE/**"] },
  "host.fs.write": { paths: ["$WORKSPACE/notes/**"] },
  "host.exec": { commands: ["git"], cwd: ["$WORKSPACE"] },
  "host.net": { hosts: ["api.github.com", "*.example.com"] },
}

const STORE: PermissionStoreData = {
  schemaVersion: 1,
  grants: {
    notes: {
      bundleSha256: "abc123def456",
      grantedAt: "2026-12-17T20:00:00Z",
      mode: "packed",
      capabilities: DECLARED,
    },
  },
}

describe("capability policy evaluator", () => {
  it("normalizes paths and matches workspace globs", () => {
    expect(normalizePosixPath("/work/a/../b/./c.txt")).toBe("/work/b/c.txt")
    expect(matchesPathPattern("/work/notes/today.md", "$WORKSPACE/notes/**", "/work")).toBe(true)
    expect(matchesPathPattern("/work/notes", "$WORKSPACE/notes/**", "/work")).toBe(true)
    expect(matchesPathPattern("/work/secret.env", "$WORKSPACE/notes/**", "/work")).toBe(false)
  })

  it("denies undeclared, ungranted, or stale-hash requests by default", () => {
    const undeclared = evaluateCapability(
      {
        skill: "notes",
        capability: "host.fs.watch",
        bundleSha256: "abc123def456",
        bundleMode: "packed",
        workspaceRoot: "/work",
        declared: DECLARED,
        targetPath: "/work/notes/a.md",
      },
      STORE,
    )
    expect(undeclared.allowed).toBe(false)
    if (!undeclared.allowed) {
      expect(undeclared.code).toBe(ERROR_CODES.E_CAPABILITY_DENIED)
    }

    const auditAllowed = evaluateCapability(
      {
        skill: "other",
        capability: "host.fs.read",
        bundleSha256: "abc123def456",
        bundleMode: "packed",
        workspaceRoot: "/work",
        declared: DECLARED,
        targetPath: "/work/README.md",
      },
      STORE,
    )
    expect(auditAllowed.allowed).toBe(true)

    const revoked = evaluateCapability(
      {
        skill: "other",
        capability: "host.fs.read",
        bundleSha256: "abc123def456",
        bundleMode: "packed",
        workspaceRoot: "/work",
        declared: DECLARED,
        targetPath: "/work/README.md",
        revokedLocally: true,
      },
      STORE,
    )
    expect(revoked.allowed).toBe(false)

    const execNetFs = evaluateCapability(
      {
        skill: "other",
        capability: "host.fs.read",
        bundleSha256: "abc123def456",
        bundleMode: "packed",
        workspaceRoot: "/work",
        declared: DECLARED,
        targetPath: "/work/README.md",
        guardrails: "exec_net",
      },
      STORE,
    )
    expect(execNetFs.allowed).toBe(true)

    const execNetShell = evaluateCapability(
      {
        skill: "other",
        capability: "host.exec",
        bundleSha256: "abc123def456",
        bundleMode: "packed",
        workspaceRoot: "/work",
        declared: DECLARED,
        command: "git",
        guardrails: "exec_net",
      },
      STORE,
    )
    expect(execNetShell.allowed).toBe(false)

    const ungranted = evaluateCapability(
      {
        skill: "other",
        capability: "host.fs.read",
        bundleSha256: "abc123def456",
        bundleMode: "packed",
        workspaceRoot: "/work",
        declared: DECLARED,
        targetPath: "/work/README.md",
        guardrails: "strict",
      },
      STORE,
    )
    expect(ungranted.allowed).toBe(false)

    const staleHash = evaluateCapability(
      {
        skill: "notes",
        capability: "host.fs.read",
        bundleSha256: "tampered9999",
        bundleMode: "packed",
        workspaceRoot: "/work",
        declared: DECLARED,
        targetPath: "/work/README.md",
        guardrails: "strict",
      },
      STORE,
    )
    expect(staleHash.allowed).toBe(false)
    if (!staleHash.allowed) {
      expect(staleHash.reason).toContain("bundleSha256 mismatch")
    }
  })

  it("blocks symlink escapes via canonicalTargetPath and path traversal", () => {
    const allowed = evaluateCapability(
      {
        skill: "notes",
        capability: "host.fs.write",
        bundleSha256: "abc123def456",
        bundleMode: "packed",
        workspaceRoot: "/work",
        declared: DECLARED,
        targetPath: "/work/notes/item.md",
        canonicalTargetPath: "/work/notes/item.md",
      },
      STORE,
    )
    expect(allowed.allowed).toBe(true)

    const symlinkEscape = evaluateCapability(
      {
        skill: "notes",
        capability: "host.fs.write",
        bundleSha256: "abc123def456",
        bundleMode: "packed",
        workspaceRoot: "/work",
        declared: DECLARED,
        targetPath: "/work/notes/link.md",
        canonicalTargetPath: "/etc/passwd",
      },
      STORE,
    )
    expect(symlinkEscape.allowed).toBe(false)

    const traversal = evaluateCapability(
      {
        skill: "notes",
        capability: "host.fs.write",
        bundleSha256: "abc123def456",
        bundleMode: "packed",
        workspaceRoot: "/work",
        declared: DECLARED,
        targetPath: "/work/notes/../../etc/hosts",
        canonicalTargetPath: "/etc/hosts",
      },
      STORE,
    )
    expect(traversal.allowed).toBe(false)
  })

  it("enforces exec command allowlist, shell meta rejection, and net host allowlist", () => {
    expect(
      evaluateCapability(
        {
          skill: "notes",
          capability: "host.exec",
          bundleSha256: "abc123def456",
          bundleMode: "packed",
          workspaceRoot: "/work",
          declared: DECLARED,
          command: "git",
          cwd: "/work",
          canonicalCwd: "/work",
        },
        STORE,
      ).allowed,
    ).toBe(true)

    expect(
      evaluateCapability(
        {
          skill: "notes",
          capability: "host.exec",
          bundleSha256: "abc123def456",
          bundleMode: "packed",
          workspaceRoot: "/work",
          declared: DECLARED,
          command: "git; rm -rf /",
        },
        STORE,
      ).allowed,
    ).toBe(false)

    expect(
      evaluateCapability(
        {
          skill: "notes",
          capability: "host.net",
          bundleSha256: "abc123def456",
          bundleMode: "packed",
          workspaceRoot: "/work",
          declared: DECLARED,
          netUrl: "https://sub.example.com/v1/items",
        },
        STORE,
      ).allowed,
    ).toBe(true)

    expect(
      evaluateCapability(
        {
          skill: "notes",
          capability: "host.net",
          bundleSha256: "abc123def456",
          bundleMode: "packed",
          workspaceRoot: "/work",
          declared: DECLARED,
          netUrl: "https://evil.org/exfil",
        },
        STORE,
      ).allowed,
    ).toBe(false)
  })

  it("refuses promoting a dev grant to authorize a packed bundle", () => {
    const devStore: PermissionStoreData = {
      schemaVersion: 1,
      grants: {
        notes: {
          bundleSha256: "abc123def456",
          grantedAt: "2026-12-17T20:00:00Z",
          mode: "dev",
          workspaceRoot: "/work",
          capabilities: DECLARED,
        },
      },
    }

    const res = evaluateCapability(
      {
        skill: "notes",
        capability: "host.fs.read",
        bundleSha256: "abc123def456",
        bundleMode: "packed",
        workspaceRoot: "/work",
        declared: DECLARED,
        targetPath: "/work/a.md",
        guardrails: "strict",
      },
      devStore,
    )
    expect(res.allowed).toBe(false)
  })
})
