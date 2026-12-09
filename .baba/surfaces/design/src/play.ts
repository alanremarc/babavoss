// The player: one scenario played on the demo project through the framework's own code, with no agent and no harness. The
// demo is made in a directory of its own, a project with a .baba/ whose surfaces are this surface's demo/surfaces. Every
// text the agent would be given comes from running the word, .baba/node_modules/.bin/baba, as the agent's shell runs it.
// The root's runtime is woken as in a session, in its own process. The person acts as their page does, by the door, and
// the build moves as its file is written. Nothing told is made here: the player only records it, with what changed in
// the project and what the person's page showed.
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout as sleep } from "node:timers/promises"
import type { Json } from "babavoss/core/index.ts"
import { endDeaf, type Endpoint } from "../../../../framework/core/runtime/service.ts"
import { HOME, placeOf, pointedSince, type Pointed } from "../../../../framework/shell/ui/pointing.ts"
import { newestFirst, openOrder, successor } from "../../../../framework/shell/ui/rail.ts"
import type { Scenario, Scripted, Step } from "./scenarios.ts"

/** The session the demo runs in. */
export const SESSION = "demo"
/** The word in the demo project, as the root names it to the agent. */
export const WORD = ".baba/node_modules/.bin/baba"
/** What stands for the demo's own directory in what is recorded: it differs on every play and means nothing. */
export const PROJECT = "<project>"

/** One piece of text the agent is given: the command that answered, and the text. */
export type Telling = { carrier: string; text: string }
/**
 * One step as played: who moved, what they did, what changed in the project as the page sees it, and what the agent was
 * given. `timing`: why what it was given may differ from play to play.
 */
export type Played = {
  who: "harness" | "person" | "agent" | "surface" | "root" | "project"
  did: string
  changed: string[]
  tellings: Telling[]
  page: Page
  timing?: string
}
/** An open tab as the person's page draws it. */
export type Drawn = { at: string; surface: string; view: Json }
/** What the person's page showed after a step: the open tabs, and the one in front (`shown`). */
export type Page = { tabs: Drawn[]; shown?: string; asleep?: true }
export type Play = { name: string; steps: Played[]; error?: string }

const FRAMEWORK = realpathSync(dirname(fileURLToPath(import.meta.resolve("babavoss/package.json"))))
const BABA = join(FRAMEWORK, "bin/baba.ts")
const SURFACES = realpathSync(fileURLToPath(new URL("../demo/surfaces", import.meta.url)))
const BUILD = "build.txt"
const CLOCK = fileURLToPath(new URL("./clock.ts", import.meta.url))
const AHEAD = "clock"
const RELOAD_MS = 10_000
const ENTRIES = (dir: string) => [join(FRAMEWORK, "framework/shell/scripts/open.ts"), join(dir, ".baba/node_modules/babavoss/framework/shell/scripts/open.ts")]

export const PLAYS = join(realpathSync(tmpdir()), `babavoss-design-${Bun.hash(SURFACES).toString(36)}`)
const LIVE = Symbol.for("babavoss.design.plays")
const live = (): Set<string> => ((globalThis as { [LIVE]?: Set<string> })[LIVE] ??= new Set())
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)

    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

async function removed(dir: string) {
  try {
    const at = JSON.parse(readFileSync(join(dir, ".baba/.state/sessions", SESSION, "baba/service.json"), "utf8")) as Endpoint

    for (const entry of ENTRIES(dir)) if (alive(at.pid) && (await endDeaf(at, entry, SESSION))) break
  } catch {}
  rmSync(dir, { recursive: true, force: true })
}

export async function swept() {
  let names: string[] = []

  try {
    names = readdirSync(PLAYS)
  } catch {}
  await Promise.all(
    names.map((name) => {
      const dir = join(PLAYS, name)
      const owner = Number(name.split("-")[0])

      return live().has(dir) || (owner !== process.pid && alive(owner)) ? undefined : removed(dir)
    }),
  )
}

const short = (v: Json | undefined) => {
  const s = v === undefined ? "–" : JSON.stringify(v)

  return s.length > 80 ? `${s.slice(0, 79)}…` : s
}
const named = (v: Json, i: number) => {
  const row = v && typeof v === "object" && !Array.isArray(v) ? v : {}
  const id = [row.at, row.n, row.name].find((x) => typeof x === "string" || typeof x === "number")

  return id === undefined ? String(i) : String(id)
}
function flat(value: Json | undefined, at = "", out = new Map<string, Json>()): Map<string, Json> {
  if (value && typeof value === "object" && !Array.isArray(value) && value.kind === "handle") return out
  if (Array.isArray(value) && value.every((v) => v === null || typeof v !== "object")) out.set(at, value)
  else if (Array.isArray(value)) value.forEach((v, i) => flat(v, `${at}[${named(v, i)}]`, out))
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) if (!(k === "at" && at.endsWith("]"))) flat(v, at ? `${at}.${k}` : k, out)
  } else if (value !== undefined) out.set(at, value)

  return out
}
const said = (key: string) => key.replace(/^.*?(\w+)\[([^\]]*)\](?!.*\[)/, "$1 $2")
export function changes(before: Json | undefined, after: Json | undefined): string[] {
  const a = flat(before)
  const b = flat(after)
  const lines: string[] = []
  const rowOf = (k: string) => k.slice(0, k.lastIndexOf("]") + 1)
  const has = (of: Map<string, Json>, row: string) => [...of.keys()].some((k) => k === row || k.startsWith(`${row}.`) || k.startsWith(`${row}[`))
  const told = new Set<string>()
  const field = (k: string, row: string) => k.slice(row.length + 1)

  for (const [k, v] of b) {
    const row = rowOf(k)

    if (row && !has(a, row)) {
      if (told.has(row)) continue
      told.add(row)
      lines.push(`+ ${said(row)}: ${[...b].filter(([x]) => rowOf(x) === row).map(([x, v]) => `${field(x, row)} ${short(v)}`).join(", ")}`)
    } else if (!a.has(k)) {
      if (!(Array.isArray(v) && !v.length && has(a, k))) lines.push(`+ ${said(k)}: ${short(v)}`)
    } else if (JSON.stringify(a.get(k)) !== JSON.stringify(v)) lines.push(`${said(k)}: ${short(a.get(k))} → ${short(v)}`)
  }
  for (const k of a.keys()) {
    const row = rowOf(k)

    if (row && !has(b, row)) {
      if (!told.has(row)) lines.push(`- ${said(row)}`)
      told.add(row)
    } else if (!b.has(k) && !has(b, k)) lines.push(`- ${said(k)}`)
  }

  return lines
}

const quoted = (s: string) => (/^[\w./=:@-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`)
const argsOf = (args: Record<string, string> = {}) => Object.entries(args).map(([k, v]) => `${k}=${v}`)

function drawn(value: Json | undefined, address: string): Json {
  if (Array.isArray(value)) return value.map((v) => drawn(v, address))
  if (!value || typeof value !== "object") return value ?? null
  if (value.kind === "handle") return { kind: "handle", name: value.name ?? "", description: value.description ?? "", open: value.open ?? {} }

  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, k === "at" && typeof v === "string" && (v === address || v.startsWith(`${address}/`)) ? v.slice(address.length) || "/" : drawn(v, address)]),
  )
}

export async function play(scenario: Scenario, signal?: AbortSignal): Promise<Play> {
  mkdirSync(PLAYS, { recursive: true })

  const dir = mkdtempSync(join(PLAYS, `${process.pid}-`))

  live().add(dir)
  try {
    return await played(scenario, dir, signal)
  } catch (error) {
    return { name: scenario.name, steps: [], error: error instanceof Error ? error.message : String(error) }
  } finally {
    await removed(dir)
    live().delete(dir)
  }
}

async function played(scenario: Scenario, dir: string, signal?: AbortSignal): Promise<Play> {
  const home = join(dir, ".baba/.state")
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    BABAVOSS_HOME: home,
    BABAVOSS_LATEST: "",
    BABAVOSS_SETTINGS: join(dir, "settings.json"),
    CLAUDE_CODE_SESSION_ID: SESSION,
    BUN_OPTIONS: `--preload ${join(dir, "clock.ts")}`,
    DESIGN_CLOCK: join(dir, AHEAD),
  }
  let ahead = 0

  for (const key of ["CODEX_THREAD_ID", "ANTIGRAVITY_CONVERSATION_ID", "BABAVOSS_BIN"]) delete env[key]
  env.BABAVOSS_DEV = scenario.steps.some((s) => s.kind === "code") ? "1" : "0"
  mkdirSync(join(dir, ".baba/node_modules/.bin"), { recursive: true })
  symlinkSync(BABA, join(dir, ".baba/node_modules/.bin/baba"))
  writeFileSync(join(dir, ".baba/package.json"), JSON.stringify({ name: "demo", private: true, type: "module" }))
  cpSync(CLOCK, join(dir, "clock.ts"))
  if (scenario.steps.some((s) => s.kind === "code")) {
    cpSync(SURFACES, join(dir, ".baba/surfaces"), { recursive: true, dereference: true })
    symlinkSync(FRAMEWORK, join(dir, ".baba/node_modules/babavoss"))
    symlinkSync(join(FRAMEWORK, "node_modules"), join(dir, "node_modules"))
  } else symlinkSync(SURFACES, join(dir, ".baba/surfaces"))

  const own = (text: string) => text.replaceAll(dir, PROJECT).trimEnd()
  const nap = (ms: number) => sleep(ms, undefined, signal && { signal })
  const run = async (cmd: string[], stdin?: string, stop: AbortSignal | undefined = signal) => {
    const child = Bun.spawn(cmd, { cwd: dir, env, stdin: stdin === undefined ? "ignore" : new Blob([stdin]), stdout: "pipe", stderr: "pipe", ...(stop && { signal: stop }) })
    const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])

    return own([out.trimEnd(), err.trimEnd()].filter(Boolean).join("\n"))
  }
  const heldGen = new Map<string, number>()
  const tabKeyOf = (path: string) => {
    const m = /^\/tabs\/(\d+)/.exec(path)

    return m ? `/tabs/${m[1]}` : path.startsWith("/") && path !== "/" ? `/${path.split("/")[1]}` : undefined
  }
  const learnGens = (path: string | undefined, text: string) => {
    for (const m of text.matchAll(/(?:\+ )?(\/[^\s"]+)[^(\n]*\(tab (\d+), gen (\d+)\)/g)) {
      const gen = Number(m[3])

      heldGen.set(m[1]!, gen)
      heldGen.set(`/tabs/${m[2]}`, gen)
    }
    const key = path ? tabKeyOf(path) : undefined
    const single = [...text.matchAll(/^gen: (\d+)$/gm)].at(-1)

    if (key && single) heldGen.set(key, Number(single[1]))
  }
  const word = async (args: string[], learnFor?: string): Promise<Telling> => {
    const text = await run([join(dir, WORD), ...args])

    learnGens(learnFor, text)

    return {
      carrier: `answer to ${args[0] === "-e" ? `${WORD} -e …` : [WORD, ...args.map(quoted)].join(" ")}`,
      text,
    }
  }
  const endpoint = () => {
    try {
      return JSON.parse(readFileSync(join(home, "sessions", SESSION, "baba", "service.json"), "utf8")) as { port: number; token: string }
    } catch {
      return undefined
    }
  }
  const page = async (path: string, call?: { handle: string; args: Json }): Promise<Json | undefined> => {
    const at = endpoint()

    if (!at) return undefined
    try {
      const response = await fetch(`http://127.0.0.1:${at.port}${path}`, {
        method: call ? "POST" : "GET",
        headers: {
          accept: "application/json",
          "babavoss-service": at.token,
          "babavoss-actor": "person",
          "content-type": "application/json",
        },
        ...(call && { body: JSON.stringify(call) }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000),
      })

      return (await response.json()) as Json
    } catch {
      return undefined
    }
  }
  const tabsOf = (root: Json | undefined) => (root as { tabs?: { at: string; n: number; surface: string }[] } | undefined)?.tabs ?? []
  let seen = 0
  const look = async () => {
    const root = await page("/")
    type Entry = { n: number; who: string; by?: string; surface: string; at: string | null; did?: string; times?: number; refused?: string; said?: string[] }
    const activity = (await page("/activity")) as { entries?: Entry[] | string } | undefined
    const fresh = Array.isArray(activity?.entries) ? activity.entries.filter((e) => e.n > seen).reverse() : []
    const tabs = await Promise.all(tabsOf(root).map(async (t): Promise<Drawn> => ({ at: t.at, surface: t.surface, view: drawn(await page(t.at), t.at) })))

    seen = Math.max(seen, ...fresh.map((e) => e.n))

    const line = (e: Entry) =>
      [
        `activity: ${e.who}${e.by ? ` ${e.by}` : ""} · ${e.surface} ${e.at ?? ""} · ${e.did ?? ""}${e.times ? ` ×${e.times}` : ""}`,
        ...(e.refused !== undefined ? [`refused: ${e.refused}`] : []),
        ...(e.said ?? []).map((s) => `said: ${s}`),
      ].join(" · ")

    return { root, tabs, activity: fresh.map(line) }
  }
  const tabOf = (root: Json | undefined, surface: string) => tabsOf(root).find((t) => t.surface === surface)?.at
  let at = HOME
  let pointed: number | undefined
  const activeIn = (rows: { at: string; n: number }[]) => (at === HOME || rows.some((r) => r.at === at) ? at : (rows.find((r) => at === `/tabs/${r.n}`)?.at ?? HOME))
  const shownAfter = (step: Step, previous: Json | undefined, root: Json | undefined) => {
    const rows = tabsOf(root)
    const active = () => activeIn(rows)
    const front = activeIn(tabsOf(previous))
    const moved = (path: string, handle: string, args: Record<string, Json> = {}) => {
      const key = placeOf(path).key

      if (key !== HOME) at = key
      else if (handle === "open") at = newestFirst(rows.filter((r) => r.surface === args.surface))[0]?.at ?? at
      else if (handle === "close") {
        const closed = tabsOf(previous).find((t) => t.n === args.n)

        if (closed?.at === front) at = successor(openOrder(tabsOf(previous)), closed.at) ?? HOME
      }
    }

    if (step.kind === "act") moved(step.path, step.handle, step.args)
    if (step.kind === "acts") for (const c of step.calls) moved(c.path, c.handle, c.args)

    const { seen, fresh } = pointedSince(pointed, (root as { pointed?: Pointed } | undefined)?.pointed)

    pointed = seen
    if (fresh && rows.some((r) => r.at === placeOf(fresh.at).key)) at = placeOf(fresh.at).key
    if (!rows.some((r) => at === `/tabs/${r.n}`)) at = active()

    return at === HOME ? undefined : active()
  }
  let waiting: Promise<Telling> | undefined
  const steps: Played[] = []
  let before = await look()

  const descriptions = async () => JSON.stringify(((await page("/")) as { surfaces?: { name: string; description?: string }[] } | undefined)?.surfaces ?? null)
  let loaded: string | undefined
  const one = async (step: Step): Promise<Omit<Played, "changed" | "page">> => {
    switch (step.kind) {
      case "start": {
        await run([process.execPath, BABA, "start"])
        const answer = await word(["/"])

        return { who: "agent", did: `${WORD} /`, tellings: [answer] }
      }
      case "say":
        return { who: "person", did: `says: ${step.text}`, tellings: [] }
      case "read": {
        const did = `${WORD} ${step.path}`

        return { who: "agent", did, tellings: [await word([step.path], step.path)] }
      }
      case "call": {
        const key = tabKeyOf(step.path)
        const gen = key ? heldGen.get(key) : undefined
        const args = [...(gen !== undefined ? ["--gen", String(gen)] : []), step.path, step.handle, ...argsOf(step.args)]
        const did = [WORD, ...args.map(quoted)].join(" ")

        return { who: "agent", did, tellings: [await word(args, step.path)] }
      }
      case "program": {
        const tab = /root\.read\("(\/[^"]+)"\)/.exec(step.code)?.[1]
        const answer = await word(["-e", step.code], tab)

        // Sync heldGen after raw `root.call` loops that do not print `gen: N` lines.
        if (tab) {
          const refreshed = await run([join(dir, WORD), tab])

          learnGens(tab, refreshed)
        }

        return { who: "agent", did: `${WORD} -e …, a program: ${step.what}`, tellings: [answer] }
      }
      case "wait":
        waiting = word(["wait", String(step.seconds)])
        await nap(400)

        return { who: "agent", did: `${WORD} wait ${step.seconds}, and waits`, tellings: [] }
      case "waited": {
        const answer = await (waiting ?? Promise.resolve({ carrier: "no wait", text: "" }))

        waiting = undefined

        return { who: "agent", did: "the wait ends", tellings: [answer] }
      }
      case "act": {
        const answer = (await page(step.path, { handle: step.handle, args: step.args ?? {} })) as { outcome?: string; reason?: string } | undefined
        const args = Object.entries(step.args ?? {}).map(([k, v]) => `${k}=${JSON.stringify(v)}`)

        return {
          who: "person",
          did: `on the page: ${step.handle}${args.length ? ` ${args.join(" ")}` : ""} at ${step.path}${answer?.outcome === "refused" ? `, refused: ${answer.reason}` : ""}`,
          tellings: [],
        }
      }
      case "acts": {
        let refused = 0

        for (const c of step.calls) if (((await page(c.path, { handle: c.handle, args: c.args ?? {} })) as { outcome?: string } | undefined)?.outcome === "refused") refused++

        return { who: "person", did: `on the page: ${step.what}${refused ? `, ${refused} refused` : ""}`, tellings: [] }
      }
      case "go": {
        const root = await page("/")
        const point = (root as { pointed?: Pointed } | undefined)?.pointed

        if (point && tabsOf(root).some((r) => r.at === placeOf(point.at).key)) at = placeOf(point.at).key

        return { who: "person", did: `goes where the agent pointed them${point ? `: ${point.at}` : ", but it pointed nowhere"}`, tellings: [] }
      }
      case "code": {
        const file = join(dir, ".baba/surfaces", step.surface, step.file)
        let text = readFileSync(file, "utf8")

        loaded = await descriptions()
        for (const [from, to] of step.edits) {
          if (!text.includes(from)) throw new Error(`${step.surface}/${step.file} has no ${JSON.stringify(from)} to change`)
          text = text.replace(from, to)
        }
        writeFileSync(file, text)

        return { who: "project", did: `the code changes: ${step.what}`, tellings: [] }
      }
      case "reloaded": {
        const until = Date.now() + RELOAD_MS

        while (Date.now() < until && (await descriptions()) === loaded) await nap(50)

        const seen = (await descriptions()) !== loaded

        return {
          who: "root",
          did: seen ? "the root has loaded the changed code" : `the root did not show the changed code within ${RELOAD_MS / 1000}s`,
          tellings: [],
          ...(!seen && { timing: "the reload was not seen in time" }),
        }
      }
      case "pause":
        ahead += step.seconds * 1000
        writeFileSync(join(dir, AHEAD), String(ahead))

        return { who: "root", did: `${step.seconds} seconds pass with no call`, tellings: [] }
      case "build": {
        appendFileSync(join(dir, BUILD), `${step.line}\n`)

        const at = tabOf(before.root, "build")
        const status = step.line.split(":")[0]

        for (let i = 0; at && i < 100; i++) {
          if (((await page(at)) as { status?: string } | undefined)?.status === status) break
          await nap(20)
        }

        return { who: "surface", did: `the build moves by itself: ${step.line}`, tellings: [] }
      }
      case "sleep":
        await run([join(dir, WORD), "sleep"])
        for (let i = 0; endpoint() && i < 100; i++) await nap(20)

        return { who: "root", did: "the root goes to sleep, its state kept", tellings: [] }
    }
  }

  try {
    for (const step of scenario.steps as Scripted[]) {
      if (signal?.aborted) throw new Error("stopped")

      const done = { ...(await one(step)), ...(step.timing && { timing: step.timing }) }

      if (signal?.aborted) throw new Error("stopped")
      const after = await look()

      const shown = after.root === undefined ? undefined : shownAfter(step, before.root, after.root)
      const page: Page =
        after.root === undefined ? { ...(steps.at(-1)?.page ?? { tabs: [] }), asleep: true } : { tabs: after.tabs, ...(shown && { shown }) }

      steps.push({ ...done, changed: [...after.activity, ...(after.root === undefined ? [] : changes(before.root, after.root))], page })
      if (after.root !== undefined) before = after
    }

    return { name: scenario.name, steps }
  } catch (error) {
    return { name: scenario.name, steps, error: signal?.aborted ? "stopped" : error instanceof Error ? error.message : String(error) }
  } finally {
    await waiting?.catch(() => {})
    if (endpoint()) await run([join(dir, WORD), "close"], undefined, AbortSignal.timeout(10_000)).catch(() => "")
    for (let i = 0; endpoint() && i < 100; i++) await sleep(20)
  }
}
