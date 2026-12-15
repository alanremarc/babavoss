// A conversation that joins another's session: its commands act on that session's board under its own name, and what it
// has seen is kept apart from root's, so each is told the other's changes by name.
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { joinSession, joinedOf, sessionName } from "../../framework/runtime/state/names.ts"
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

it("refuses a name no session has, and a member called root", () => {
  const s = setup()

  s.open()

  const name = sessionName("S", s.env)

  expect(() => joinSession("M", "no-such-name", "builder", s.env)).toThrow("no session is named no-such-name")
  expect(() => joinSession("M", name, "root", s.env)).toThrow("not root")
})

it("four processes that join at once all succeed, and a reader never finds the join missing or half written", async () => {
  const s = setup()

  s.open()

  const name = sessionName("S", s.env)
  const names = join(import.meta.dir, "../../framework/runtime/state/names.ts")
  const program = `import { joinSession } from ${JSON.stringify(names)}; for (let i = 0; i < 40; i++) joinSession("S", ${JSON.stringify(name)}, "m" + process.argv[1])`

  joinSession("S", name, "first", s.env)

  const joins = [1, 2, 3, 4].map((n) => Bun.spawn([process.execPath, "-e", program, String(n)], { env: s.env, stdout: "pipe", stderr: "pipe" }))
  let reads = 0
  let missing = 0

  while (joins.some((child) => child.exitCode === null)) {
    reads++
    if (joinedOf("S", s.env)?.session !== "S") missing++
    await Bun.sleep(0)
  }
  for (const child of joins) expect(await child.exited, await new Response(child.stderr).text()).toBe(0)
  expect(reads).toBeGreaterThan(0)
  expect(missing).toBe(0)
})
