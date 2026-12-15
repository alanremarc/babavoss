// `--as NAME`: who runs a command in a conversation its members share, lifted from the arguments and checked against
// whether the conversation is shared. No answer tells a caller that named a member that it is root.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { liftAs, memberIn } from "../../framework/runtime/bv/bv.ts"
import { joinSession, sessionName } from "../../framework/runtime/state/names.ts"

const homes: string[] = []
const home = (id = "sess-root") => {
  const dir = mkdtempSync(join(tmpdir(), "baba-as-"))

  homes.push(dir)

  return { BABAVOSS_HOME: dir, CLAUDE_CODE_SESSION_ID: id }
}

afterEach(() => {
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const lifted = (args: string[]) => {
  const rest = [...args]

  return { as: liftAs(rest), rest }
}

it("lifts --as NAME and --as=NAME anywhere but the program, and after the program only as the last word", () => {
  expect(lifted(["/tribe", "--as", "alpha"])).toEqual({ as: "alpha", rest: ["/tribe"] })
  expect(lifted(["--as=alpha", "/tribe", "say", "text=hi"])).toEqual({ as: "alpha", rest: ["/tribe", "say", "text=hi"] })
  expect(lifted(["-e", "print(1)", "--as", "alpha"])).toEqual({ as: "alpha", rest: ["-e", "print(1)"] })
  expect(lifted(["/tribe", "-e", "-", "--as=alpha"])).toEqual({ as: "alpha", rest: ["/tribe", "-e", "-"] })
  expect(lifted(["-e", "--as"])).toEqual({ as: undefined, rest: ["-e", "--as"] })
  expect(lifted(["/tribe", "text=--as"])).toEqual({ as: undefined, rest: ["/tribe", "text=--as"] })
  expect(() => lifted(["-e", "print(1)", "--as", "alpha", "more"])).toThrow("--as goes before -e")
  expect(() => lifted(["/tribe", "--as"])).toThrow("--as requires NAME")
  expect(() => lifted(["/tribe", "--as="])).toThrow("--as requires NAME")
  expect(() => lifted(["--as", "alpha", "/tribe", "--as", "beta"])).toThrow("--as is given twice")
  expect(() => lifted(["--as=alpha", "/tribe", "--as=alpha"])).toThrow("--as is given twice")
})

it("takes --as root from the session's own conversation before and after sharing, and refuses a member's name where nothing is shared", () => {
  const env = home()
  const own = sessionName("sess-root", env)

  expect(memberIn("sess-root", env)).toBeUndefined()
  expect(memberIn("sess-root", env, "root")).toBeUndefined()
  expect(() => memberIn("sess-root", env, "alpha")).toThrow("--as alpha names a member of a shared conversation, and this one is not shared")
  expect(() => memberIn("sess-root", env, "alpha")).not.toThrow("root here")

  joinSession("sess-root", own, "alpha", env)
  expect(memberIn("sess-root", env, "root")).toBeUndefined()
  expect(memberIn("sess-root", env, "beta")).toBe("beta")
  expect(() => memberIn("sess-root", env)).toThrow("this conversation is shared")
  // Another session, named with --session, from the shared conversation: no member there, and sharing has not ended.
  expect(() => memberIn("sess-other", env, "beta")).toThrow("--session sess-other is another, where it is no member")
  expect(() => memberIn("sess-other", env, "beta")).not.toThrow("ended sharing")

  // Sharing ended: a late member is told to stop, never that it is root.
  joinSession("sess-root", own, "root", env)
  expect(() => memberIn("sess-root", env, "alpha")).toThrow("root has ended sharing and your work here is over: stop and report")
})

it("refuses every --as from a conversation joined to another's session, and names it as the member it joined as", () => {
  const env = home("sess-member")
  const other = sessionName("sess-other", env)

  joinSession("sess-member", other, "builder", env)
  expect(memberIn("sess-other", env)).toBe("builder")
  expect(() => memberIn("sess-other", env, "root")).toThrow("this conversation joined its session as builder and is not shared")
  expect(() => memberIn("sess-other", env, "builder")).toThrow("its commands run as builder without --as")
})
