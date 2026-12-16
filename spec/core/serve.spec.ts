// A baba's page as its own process serves it: built on demand, kept between processes, and built again once a file
// it was made of changed, wherever the file is: the baba's src, a package reached through a link, a path into the repository.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, expect, it } from "bun:test"
import { action, serveBaba, baba, view, type ServedBaba } from "../../core/baba/index.ts"

const checkout = fileURLToPath(new URL("../..", import.meta.url))
const dirs: string[] = []
const served: ServedBaba[] = []
const plain = baba<Record<string, never>, { kind: "none" }, never>({
  description: "A page made of files outside its package.",
  init: () => ({}),
  update: (model) => ({ model }),
  view: (_model, path) => (path === "/" ? { title: "Outside" } : undefined),
  run: async () => {},
  failed: () => ({ kind: "none" }),
})

afterEach(async () => {
  for (const one of served.splice(0)) await one.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/**
 * A repository with a baba whose page imports its own src, a workspace package through its link in node_modules, and
 * a file of another package by a relative path. Each gives the page a word and a utility class.
 */
const repository = () => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "serve-page-")))
  const ui = join(repo, "skill/baba/ui")
  const files = {
    own: join(repo, "skill/baba/src/words.ts"),
    linked: join(repo, "packages/linked/words.tsx"),
    engine: join(repo, "packages/engine/src/words.ts"),
  }
  const word = (from: keyof typeof files, text: string, look: string) =>
    writeFileSync(files[from], `export const ${from}Word = "${text}"\nexport const ${from}Look = "${look}"\n`)

  dirs.push(repo)
  for (const dir of [ui, join(repo, "skill/baba/src"), join(repo, "packages/linked"), join(repo, "packages/engine/src"), join(repo, "node_modules")])
    mkdirSync(dir, { recursive: true })
  symlinkSync(checkout, join(repo, "node_modules/babavoss"))
  symlinkSync(join(repo, "packages/linked"), join(repo, "node_modules/linked"))
  writeFileSync(join(repo, "packages/linked/package.json"), JSON.stringify({ name: "linked", type: "module" }))
  word("own", "own-one", "pt-[11px]")
  word("linked", "linked-one", "pt-[12px]")
  word("engine", "engine-one", "pt-[13px]")
  writeFileSync(
    join(ui, "index.tsx"),
    `import { linkedLook, linkedWord } from "linked/words.tsx"
import { engineLook, engineWord } from "../../../packages/engine/src/words.ts"
import { ownLook, ownWord } from "../src/words.ts"

export default function Page() {
  return <p className={[ownLook, linkedLook, engineLook].join(" ")}>{[ownWord, linkedWord, engineWord].join(" ")}</p>
}
`
  )

  return { state: join(repo, "state"), ui, word }
}

/** The baba served by a process of its own, as a session's supervisor starts one; a spec ends it before it starts the next. */
const process = async (at: { state: string; ui: string }, dev = false) => {
  const one = await serveBaba(plain, { ui: at.ui, stateDir: at.state, dev, announce: false, handleSignals: false, log: () => {} })
  const asked = () => fetch(one.url, { headers: { accept: "text/html" } })

  served.push(one)

  /** What a browser is given: the page, and the script and the stylesheet it names. */
  const page = async () => {
    const html = await (await asked()).text()
    const [script, styles] = await Promise.all(
      [/\/_\/[^"]+\.js/, /\/_\/[^"]+\.css/].map(async (asset) => (await fetch(one.url + asset.exec(html)![0])).text())
    )

    return { html, script: script!, styles: styles! }
  }

  return { asked, page, end: () => one.close() }
}
/** When the page kept in `state` was built. */
const builtAt = (state: string) => statSync(join(state, "ui-cache/index.html")).mtimeMs
const rule = (look: string) => `.${look.replace("[", "\\[").replace("]", "\\]")}`
const edits = [
  ["own", "own-two", "pt-[21px]"],
  ["linked", "linked-two", "pt-[22px]"],
  ["engine", "engine-two", "pt-[23px]"],
] as const

it("builds the page of the files it imports from outside its package, and styles it by the classes they use", async () => {
  const at = repository()
  const { script, styles } = await (await process(at)).page()

  for (const word of ["own-one", "linked-one", "engine-one"]) expect(script).toContain(word)
  for (const look of ["pt-[11px]", "pt-[12px]", "pt-[13px]"]) expect(styles).toContain(rule(look))
}, 30_000)

it("keeps the built page between processes, and builds it again once a file it was made of outside its package changed", async () => {
  const at = repository()
  let running = await process(at)
  let before = (await running.page()).html
  let built = builtAt(at.state)

  // Nothing changed: the next process serves the page that was kept.
  await running.end()
  running = await process(at)
  expect([(await running.page()).html, builtAt(at.state)]).toEqual([before, built])

  for (const [from, text, look] of edits) {
    // A process in normal mode serves the page it has; the one after it finds the file changed, and builds again.
    at.word(from, text, look)
    expect([(await running.page()).html, builtAt(at.state)]).toEqual([before, built])
    await running.end()
    running = await process(at)

    const { html, script, styles } = await running.page()

    expect(html).not.toBe(before)
    expect(builtAt(at.state)).toBeGreaterThan(built)
    expect(script).toContain(text)
    expect(styles).toContain(rule(look))
    before = html
    built = builtAt(at.state)
  }
}, 30_000)

it("in dev mode builds the page again as it is next asked for, once a file it was made of outside its package changed", async () => {
  const at = repository()
  const { page } = await process(at, true)
  let before = (await page()).html
  const built = builtAt(at.state)

  expect([(await page()).html, builtAt(at.state)]).toEqual([before, built])
  for (const [from, text, look] of edits) {
    at.word(from, text, look)

    const { html, script, styles } = await page()

    expect(html).not.toBe(before)
    expect(script).toContain(text)
    expect(styles).toContain(rule(look))
    before = html
  }
}, 30_000)

it("in dev mode tries a page that did not build again as it is asked for, though what mended it is a file imported for the first time", async () => {
  const at = repository()
  const { asked, page } = await process(at, true)
  const fresh = join(at.ui, "../../../packages/engine/src/fresh.ts")
  const index = join(at.ui, "index.tsx")

  await page()
  writeFileSync(fresh, "export const fresh = (\n")
  writeFileSync(index, `import { fresh } from "../../../packages/engine/src/fresh.ts"\n${readFileSync(index, "utf8").replace("[ownWord,", "[fresh, ownWord,")}`)

  const broken = await asked()

  expect([broken.status, await broken.text()]).toEqual([500, expect.stringContaining("fresh.ts")])
  writeFileSync(fresh, 'export const fresh = "fresh-one"\n')
  expect((await page()).script).toContain("fresh-one")
}, 30_000)

it("exposes declared route patterns and actions from view() on /_/health and returns version and quiet flag on POST", async () => {
  const ping = action({
    name: "ping",
    description: "quiet ping",
    subject: {},
    inputs: {},
    quiet: true,
    update: (m: { n: number }) => ({ model: { n: m.n + 1 } }),
  })
  const bump = action({
    name: "bump",
    description: "bump",
    subject: {},
    inputs: {},
    update: (m: { n: number }) => ({ model: { n: m.n + 1 } }),
  })
  const note = action({
    name: "note",
    description: (subject: { id: string }) => `note ${subject.id}`,
    subject: { id: "string" },
    inputs: { by: { type: "number", optional: true } },
    agentOnly: true,
    update: (m: { n: number }) => ({ model: m }),
  })
  const pages = view([ping, bump, note], {
    "/": (m: { n: number }) => ({ title: "Demo", n: m.n, ping: ping.bind({}), bump: bump.bind({}) }),
    "/items/:id": (m: { n: number }, { id }) => ({ title: id, n: m.n }),
  })

  expect(pages.view.routes).toEqual(["/", "/items/:id"])

  const one = await serveBaba(
    baba<{ n: number }, { kind: "none" }, never>({
      description: "Routes test",
      init: () => ({ n: 0 }),
      update: (m, msg) => (msg.kind === "call" ? pages.update(m, msg) : { model: m }),
      view: pages.view,
      run: async () => {},
      failed: () => ({ kind: "none" }),
    }),
    { announce: false, handleSignals: false, log: () => {} }
  )

  served.push(one)

  const health = (await (await fetch(`${one.url}/_/health`, { headers: { accept: "application/json" } })).json()) as { routes?: string[]; actions?: unknown }

  expect(health.routes).toEqual(["/", "/items/:id"])
  expect(health.actions).toEqual([
    { name: "ping", description: "quiet ping", inputs: {} },
    { name: "bump", description: "bump", inputs: {} },
    { name: "note", inputs: { by: { type: "number", optional: true } }, agentOnly: true },
  ])

  const quietRes = (await (
    await fetch(`${one.url}/`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handle: "ping", args: {} }) })
  ).json()) as { outcome: string; quiet?: boolean; version?: number }

  expect(quietRes).toMatchObject({ outcome: "written", quiet: true, version: 1 })

  const loudRes = (await (
    await fetch(`${one.url}/`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handle: "bump", args: {} }) })
  ).json()) as { outcome: string; quiet?: boolean; version?: number }

  expect(loudRes).toMatchObject({ outcome: "written", version: 2 })
  expect(loudRes.quiet).toBeUndefined()
})
