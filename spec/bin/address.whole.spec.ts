// A baba reached by its address alone: from another directory, with no harness, no session and no home of the caller's,
// `baba ADDRESS` reads and acts as an agent; the baba is told `agent` and nothing more; the session's own agent is told of
// the change at its next answer; a browser's request of another origin, or the page's own, is refused; an address wakes a
// sleeping session; and `--session` given a session's name refuses with its id instead of starting a session. The root's
// own places, /skills and /settings, answer by path and by address, and their baba outlives every closed tab.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "bun:test"
import { frontFile, type Front } from "../../host/runtime/front.ts"
import { poll } from "../support/poll.ts"

const checkout = fileURLToPath(new URL("../..", import.meta.url))
const BABA = `import { action, serveBaba, baba, view } from "babavoss/core"

type Model = { text: string; by: string }
const write = action({
  name: "write",
  description: "write the note",
  subject: {},
  inputs: { text: "string" },
  update: (_m: Model, { text }, call) => ({ model: { text, by: call.actor } }),
})
const pages = view([write], { "/": (m: Model) => ({ title: "Note", text: m.text, by: m.by, write: write.bind({}) }) })

await serveBaba(baba<Model, { kind: "none" }, never>({
  description: "A note.",
  init: () => ({ text: "", by: "" }),
  update: (m, msg) => (msg.kind === "call" ? pages.update(m, msg) : { model: m }),
  view: pages.view,
  run: async () => {},
  failed: () => ({ kind: "none" }),
}))
`

test("an agent with a baba's address reads and acts on it from anywhere, and the session's own agent is told", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "baba-address-")))
  const home = join(root, "home")
  const elsewhere = join(root, "elsewhere")
  const skill = join(root, "repo/.agents/skills/note")
  const session = "address-sess"
  const own = { ...process.env, HOME: home, BABAVOSS_HOME: join(home, ".baba"), BABAVOSS_PORT: "0", CLAUDE_CODE_SESSION_ID: session, CODEX_THREAD_ID: "", ANTIGRAVITY_CONVERSATION_ID: "" }
  // The caller by address: every harness variable and BABAVOSS_* unset, and a home with nothing in it.
  const bare = Object.fromEntries(
    Object.entries({ ...process.env, HOME: elsewhere }).filter(([k]) => !k.startsWith("BABAVOSS_") && !["CLAUDE_CODE_SESSION_ID", "CODEX_THREAD_ID", "ANTIGRAVITY_CONVERSATION_ID"].includes(k))
  )
  const baba = (args: string[], env: NodeJS.ProcessEnv = own, cwd = join(root, "repo")) => {
    const r = spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd, encoding: "utf8", env })

    return { status: r.status, out: r.stdout, err: r.stderr }
  }
  const by = (args: string[]) => baba(args, bare, elsewhere)

  mkdirSync(join(skill, "baba/src"), { recursive: true })
  mkdirSync(join(skill, "baba/node_modules"), { recursive: true })
  mkdirSync(elsewhere, { recursive: true })
  symlinkSync(checkout, join(skill, "baba/node_modules/babavoss"))
  writeFileSync(join(skill, "SKILL.md"), "---\nname: note\ndescription: A note.\n---\n\n# Note\n\nRun `baba open note`.\n")
  writeFileSync(join(skill, "baba/package.json"), JSON.stringify({ name: "note", private: true, type: "module", baba: { icon: "file", serve: "bun src/serve.ts" } }))
  writeFileSync(join(skill, "baba/src/serve.ts"), BABA)

  try {
    const opened = baba(["open", "note"])

    expect(opened.status, opened.err).toBe(0)

    const page = /page: (http:\/\/\S+)/.exec(opened.out)![1]!
    const origin = new URL(page).origin
    const address = `${page}note`

    expect(baba(["/note"]).out).toContain('text: ""')

    // A read: the view whole, its generation, and its actions named by the address.
    const read = by([address])

    expect(read.status, read.err).toBe(0)
    expect(read.out).toContain('text: ""')
    expect(read.out).toContain(`actions: baba ${origin} /note ACTION`)
    // The generation is read, not pinned: a baba's first stream frame, late on a busy machine, moves it once with nothing changed.
    const gen = Number(/^gen: (\d+)$/m.exec(read.out)?.[1])

    expect(gen).toBeGreaterThan(0)

    // A call: its diff and new generation; the baba was told `agent`, and nothing of who.
    const wrote = by([address, "write", "text=hello"])

    expect(wrote.status, wrote.err).toBe(0)
    expect(wrote.out).toContain('text: "" → "hello"')
    expect(wrote.out).toContain('by: "" → "agent"')
    expect(wrote.out).toContain(`gen: ${gen + 1}\n`)

    // A stale generation refuses, as it refuses the session's own agent; the page and path apart, as the actions name them.
    const stale = by(["--gen", String(gen), origin, "/note", "write", "text=clobber"])

    expect(stale.status).toBe(1)
    expect(stale.out).toContain(`stale generation for /note (passed ${gen}, current is ${gen + 1})`)
    expect(existsSync(join(elsewhere, ".baba"))).toBe(false)

    // The session's own agent is told at its next answer, as of another's change; the caller by address consumed nothing.
    const told = baba(["/note"])

    expect(told.out).toContain("changed by another agent:")
    expect(told.out).toContain('text: "" → "hello"')
    expect(by([address]).out).not.toContain("changed by")

    // A web page cannot act: another origin is refused at the door, and the page's own origin finds the text door shut.
    const evil = await fetch(address, { method: "POST", headers: { accept: "text/plain", origin: "http://evil.example" }, body: JSON.stringify({ handle: "write", args: { text: "x" } }) })

    expect(evil.status).toBe(403)

    const site = await fetch(address, { headers: { accept: "text/plain", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors" } })

    expect(site.status).toBe(403)

    const page_ = await fetch(address, { method: "POST", headers: { accept: "text/plain", origin, "sec-fetch-site": "same-origin" }, body: JSON.stringify({ handle: "write", args: { text: "x" } }) })

    expect(page_.status).toBe(401)
    expect(by([address]).out).toContain('text: "hello"')

    // Actions at / work by address: an agent points the person at the tab, which the open pointed at already.
    expect(by([page, "show", "at=/note"])).toMatchObject({ status: 0, out: "nothing changed\n" })

    // The session's own words stay its own agent's.
    expect(by([`${origin}/_/close`, "x"]).status).toBe(1)

    // An address is this machine's: a call, and a file it would carry, goes nowhere else.
    const abroad = by(["https://example.com/note", "write", "text=hello"])

    expect(abroad.status).toBe(2)
    expect(abroad.err).toContain("not a session's address")

    // So does a path that names a host of its own after a session's address.
    for (const path of ["//example.com/note", "/\\example.com/note"]) {
      const away = by([origin, path, "write", "text=hello"])

      expect(away.status).toBe(2)
      expect(away.err).toContain("not a path of the session")
    }

    // A session's name given as its id is refused with the id, and starts no session.
    const name = /^page: \S+  (.+), a new address$/m.exec(opened.out)![1]!.toLowerCase().replace(" ", "-")
    const named = baba(["--session", name, "/"])

    expect(named.status).toBe(2)
    expect(named.err).toContain(`--session ${session}`)
    expect(existsSync(join(home, ".baba/sessions", name))).toBe(false)

    // Asleep, the session wakes for an address.
    expect(baba(["sleep"]).status).toBe(0)
    await poll(async () => (await fetch(`${origin}/`, { headers: { accept: "application/json" } })).status).toBe(503)

    const woken = by([address])

    expect(woken.status, woken.err).toBe(0)
    expect(woken.out).toContain('text: "hello"')
  } finally {
    baba(["sleep"])
    try {
      process.kill((JSON.parse(readFileSync(frontFile(own), "utf8")) as Front).pid)
    } catch {}
    rmSync(root, { recursive: true, force: true })
  }
}, 60_000)

/** The pids of the root skill's baba run for the session whose home is `home`, read from /proc. */
const rootPids = (home: string) =>
  readdirSync("/proc")
    .filter((pid) => /^\d+$/.test(pid))
    .filter((pid) => {
      try {
        return (
          readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("src/serve.ts") &&
          readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").includes(`BABAVOSS_HOME=${home}`) &&
          readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").includes("BABAVOSS_BASE_PATH=/_s/babavoss")
        )
      } catch {
        return false
      }
    })

test.skipIf(!existsSync("/proc"))("the root's own places answer by path and by address, and their baba outlives every closed tab", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "baba-root-places-")))
  const home = join(root, "home")
  const elsewhere = join(root, "elsewhere")
  const skill = join(root, "repo/.agents/skills/note")
  const babaHome = join(home, ".baba")
  const own = {
    ...process.env,
    HOME: home,
    BABAVOSS_HOME: babaHome,
    BABAVOSS_PORT: "0",
    BABAVOSS_SETTINGS: join(babaHome, "settings.json"),
    CLAUDE_CODE_SESSION_ID: "root-places",
    CODEX_THREAD_ID: "",
    ANTIGRAVITY_CONVERSATION_ID: "",
  }
  const bare = Object.fromEntries(
    Object.entries({ ...process.env, HOME: elsewhere }).filter(([k]) => !k.startsWith("BABAVOSS_") && !["CLAUDE_CODE_SESSION_ID", "CODEX_THREAD_ID", "ANTIGRAVITY_CONVERSATION_ID"].includes(k))
  )
  const baba = (args: string[], env: NodeJS.ProcessEnv = own, cwd = join(root, "repo")) => {
    const r = spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd, encoding: "utf8", env })

    return { status: r.status, out: r.stdout, err: r.stderr }
  }

  mkdirSync(join(skill, "baba/src"), { recursive: true })
  mkdirSync(join(skill, "baba/node_modules"), { recursive: true })
  mkdirSync(elsewhere, { recursive: true })
  symlinkSync(checkout, join(skill, "baba/node_modules/babavoss"))
  writeFileSync(join(skill, "SKILL.md"), "---\nname: note\ndescription: A note.\n---\n\n# Note\n\nRun `baba open note`.\n")
  writeFileSync(join(skill, "baba/package.json"), JSON.stringify({ name: "note", private: true, type: "module", baba: { icon: "file", serve: "bun src/serve.ts" } }))
  writeFileSync(join(skill, "baba/src/serve.ts"), BABA)

  try {
    const opened = baba(["open", "note"])

    expect(opened.status, opened.err).toBe(0)

    const origin = new URL(/page: (http:\/\/\S+)/.exec(opened.out)![1]!).origin
    const desk = baba(["/"])

    // / names the root's own places, and lists no tab of the root skill's.
    expect(desk.out).toContain("/skills")
    expect(desk.out).toContain("/settings")
    expect(desk.out).toMatch(/^\/note /m)
    // Opening the root skill is refused with why, not only as an open the door does not offer.
    const refused = baba(["open", "babavoss"])

    expect(refused.status).not.toBe(0)
    expect(refused.err + refused.out).toContain("babavoss is the shell itself, opened by no one")

    const skills = baba(["/skills"])

    expect(skills.status, skills.err).toBe(0)
    expect(skills.out).toContain("/skills/note")
    expect(baba(["/skills/note"]).status).toBe(0)

    const set = baba(["/settings", "set", "mode=dark"])

    expect(set.status, set.err).toBe(0)
    expect(set.out).toContain("dark")
    expect(JSON.parse(readFileSync(own.BABAVOSS_SETTINGS, "utf8"))).toMatchObject({ appearance: { mode: "dark" } })

    // Another agent, by address alone.
    const by = baba([`${origin}/settings`], bare, elsewhere)

    expect(by.status, by.err).toBe(0)
    expect(by.out).toContain("dark")

    // Shown at a place of the root's own.
    expect(baba(["/", "show", "at=/skills/note"]).status).toBe(0)

    // Every tab closed, the root's baba stays up, the same process, and its places answer.
    const before = rootPids(babaHome)

    expect(before.length).toBe(1)
    expect(baba(["/", "close", "n=1"]).status).toBe(0)
    expect(baba(["/"]).out).not.toMatch(/^\/note /m)
    expect(rootPids(babaHome)).toEqual(before)
    expect(baba(["/settings"]).out).toContain("dark")
  } finally {
    baba(["sleep"])
    try {
      process.kill((JSON.parse(readFileSync(frontFile(own), "utf8")) as Front).pid)
    } catch {}
    rmSync(root, { recursive: true, force: true })
  }
}, 60_000)
