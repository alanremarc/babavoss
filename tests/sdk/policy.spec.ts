// Unit specs for checking host calls against the paths firmware declares

import { describe, expect, it } from "bun:test"
import { ERROR_CODES } from "../../sdk/contracts/index.ts"
import type { DeclaredPaths } from "../../sdk/contracts/index.ts"
import { checkCall, matchesPathPattern, normalizePosixPath } from "../../sdk/core/index.ts"

const DECLARED: DeclaredPaths = {
  read: ["$BABA_FOLDER/**"],
  write: ["$BABA_FOLDER/notes/**"],
}

describe("checkCall", () => {
  it("normalizes paths and matches globs of the folder", () => {
    expect(normalizePosixPath("/work/a/../b/./c.txt")).toBe("/work/b/c.txt")
    expect(matchesPathPattern("/work/notes/today.md", "$BABA_FOLDER/notes/**", "/work")).toBe(true)
    expect(matchesPathPattern("/work/notes", "$BABA_FOLDER/notes/**", "/work")).toBe(true)
    expect(matchesPathPattern("/work/secret.env", "$BABA_FOLDER/notes/**", "/work")).toBe(false)
  })

  it("allows what the firmware declares and nothing else", () => {
    const undeclared = checkCall({
      tool: "notes",
      call: "host.fs.watch",
      folder: "/work",
      declared: DECLARED,
      targetPath: "/work/notes/a.md",
    })
    expect(undeclared.allowed).toBe(false)
    if (!undeclared.allowed) {
      expect(undeclared.code).toBe(ERROR_CODES.E_NOT_DECLARED)
    }

    const declared = checkCall({
      tool: "other",
      call: "host.fs.read",
      folder: "/work",
      declared: DECLARED,
      targetPath: "/work/README.md",
    })
    expect(declared.allowed).toBe(true)
  })

  it("blocks symlink escapes via canonicalTargetPath and path traversal", () => {
    const allowed = checkCall({
      tool: "notes",
      call: "host.fs.write",
      folder: "/work",
      declared: DECLARED,
      targetPath: "/work/notes/item.md",
      canonicalTargetPath: "/work/notes/item.md",
    })
    expect(allowed.allowed).toBe(true)

    const symlinkEscape = checkCall({
      tool: "notes",
      call: "host.fs.write",
      folder: "/work",
      declared: DECLARED,
      targetPath: "/work/notes/link.md",
      canonicalTargetPath: "/etc/passwd",
    })
    expect(symlinkEscape.allowed).toBe(false)

    const traversal = checkCall({
      tool: "notes",
      call: "host.fs.write",
      folder: "/work",
      declared: DECLARED,
      targetPath: "/work/notes/../../etc/hosts",
      canonicalTargetPath: "/etc/hosts",
    })
    expect(traversal.allowed).toBe(false)
  })

  it("needs no declaration for exec and net, and refuses malformed ones", () => {
    const check = (call: "host.exec" | "host.net", rest: { command?: string; netUrl?: string }) =>
      checkCall({ tool: "notes", call, folder: "/work", declared: undefined, ...rest })

    expect(check("host.exec", { command: "git" }).allowed).toBe(true)
    expect(check("host.net", { netUrl: "https://api.example.com/v1/items" }).allowed).toBe(true)
    for (const bad of [
      check("host.exec", { command: "git; ls" }),
      check("host.exec", {}),
      check("host.net", { netUrl: "file:///etc/passwd" }),
      check("host.net", {}),
    ]) {
      expect(bad).toMatchObject({ allowed: false, code: ERROR_CODES.E_INVALID_REQUEST })
    }
  })
})
