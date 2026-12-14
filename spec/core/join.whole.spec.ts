// A conversation that joins another's session: its commands act on that session's board under its own name, and what it
// has seen is kept apart from root's, so each is told the other's changes by name.
import { afterEach, expect, it } from "bun:test"
import { joinSession, joinedOf, sessionName } from "../../framework/core/state/names.ts"
import { cleanup, setup } from "../support/word.ts"

afterEach(cleanup)

it("a member joins root's session by its name, and each is told the other's change by name", () => {
  const s = setup()

  expect(s.open().status).toBe(0)

  const name = sessionName("S", s.env)
  const member = { ...s.env, CLAUDE_CODE_SESSION_ID: "M" }

  joinSession("M", name, "start-builder", member)
  expect(joinedOf("M", member)).toEqual({ session: "S", member: "start-builder" })

  const asMember = (args: string[]) => {
    const result = Bun.spawnSync([process.execPath, "spec/support/bv-cli.ts", ...args], { env: member, stdout: "pipe", stderr: "pipe" })

    return { status: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString() }
  }

  // Both read the board once, so each holds it as seen.
  expect(s.run(["/"]).status).toBe(0)
  expect(asMember(["/"]).status).toBe(0)

  const added = asMember(["/", "add", "text=from the member"])

  expect(added.status, added.err).toBe(0)
  expect(added.out).not.toContain("changed by")

  const rootRead = s.run(["/"])

  expect(rootRead.out).toContain("from the member")
  expect(rootRead.out).toContain("changed by start-builder:")

  expect(s.run(["/", "add", "text=from root"]).status).toBe(0)

  const memberRead = asMember(["/"])

  expect(memberRead.out).toContain("from root")
  expect(memberRead.out).toContain("changed by root:")
  expect(memberRead.out).not.toContain("changed by start-builder")
})

it("refuses a name no session has, its own session, and a member called root", () => {
  const s = setup()

  s.open()

  const name = sessionName("S", s.env)

  expect(() => joinSession("M", "no-such-name", "builder", s.env)).toThrow("no session is named no-such-name")
  expect(() => joinSession("S", name, "builder", s.env)).toThrow("this conversation's own session")
  expect(() => joinSession("M", name, "root", s.env)).toThrow("not root")
})
