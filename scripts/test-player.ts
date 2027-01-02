// Browser smoke tests against an isolated player and disposable projects.
import { strict as assert } from "node:assert"
import { Database } from "bun:sqlite"
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { chromium, type Response as Answer } from "playwright-core"
import { buildTools } from "./build-tools.ts"
import { testBrowserHome } from "./test-https.ts"
import { testFace } from "./test-face.ts"

const data = await mkdtemp(join(tmpdir(), "voss-browser-"))
// Keep OS prompts off the developer's desktop. Only these test processes see this PATH.
const dialog = process.platform === "darwin" ? "osascript" : "zenity"
await writeFile(
  join(data, dialog),
  `#!/bin/sh
printf '%s' "$*" > "$BABAVOSS_DATA/prompt"
case "$(cat "$BABAVOSS_DATA/choice")" in
  remember) echo "Always allow"; if [ "$0" = "$BABAVOSS_DATA/zenity" ]; then exit 1; fi ;;
  deny) if [ "$0" = "$BABAVOSS_DATA/zenity" ]; then echo "GTK warning" >&2; exit 1; else echo "Deny"; fi ;;
  *) exit 2 ;;
esac
`,
  { mode: 0o700 }
)
const choice = join(data, "choice")
await writeFile(choice, "deny")
const fixture = join(data, "skills", "fixture", "babas", "module")
await mkdir(join(fixture, "assets"), { recursive: true })
await writeFile(
  join(fixture, "index.html"),
  '<script src="/_/sdk.js"></script><script type="module" src="assets/main.js"></script><body></body>'
)
await writeFile(join(fixture, "assets", "main.js"), 'await voss.ready; document.body.textContent = "Loaded module"')
// Separate registered roots can share both the directory basename and the same baba name.
await mkdir(join(data, "projects"))
for (const name of ["empty", ...Array.from({ length: 18 }, (_, i) => "studio-" + (i + 1))]) {
  const folder = join(data, "fixtures", name, "checkout")
  await mkdir(folder, { recursive: true })
  if (name !== "empty") {
    const app = join(folder, "skills", "editorial", "babas", "notes")
    await mkdir(app, { recursive: true })
    await writeFile(join(app, "index.html"), '<script src="/_/sdk.js"></script><body>' + name + "</body>")
  }
  await symlink(folder, join(data, "projects", name))
}
// Only this disposable registered project has a predictable branch and linked checkout.
const gitFolder = join(data, "fixtures", "studio-1", "checkout")
const linkedFolder = join(data, "fixtures", "proofs")
function gitFixture(...args: string[]) {
  const result = Bun.spawnSync(
    [
      "git",
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      ...args,
    ],
    { cwd: gitFolder }
  )
  assert.equal(result.exitCode, 0, result.stderr.toString())
}
gitFixture("init", "-b", "main")
gitFixture("commit", "--allow-empty", "-m", "fixture")
gitFixture("worktree", "add", "-b", "review/copy", linkedFolder)
// A registered package whose program reads and refuses, beside a file that changes under its open baba.
const films = join(data, "fixtures", "studio-18", "checkout")
const filmsPackage = join(films, "skills", "cinema")
await mkdir(join(filmsPackage, "tools"), { recursive: true })
await mkdir(join(filmsPackage, "babas", "films"), { recursive: true })
await writeFile(join(films, "films.json"), '["Harbor"]')
await writeFile(
  join(films, "films.sh"),
  `if [ "$1" = list ]; then cat films.json; else echo "{\\"error\\":\\"The $VOSS_CALLER cannot cut a locked film\\"}"; fi`
)
await writeFile(
  join(filmsPackage, "tools", "index.ts"),
  `// The films of the fixture.
import { tool, type Package } from "@voss/tools"
const run = (name: string) => ({ kind: "command" as const, run: ["sh", "films.sh", name] })
export default {
  babas: { films: { title: "Films", watch: ["films.json"] } },
  tools: {
    "films.list": tool({ description: "List", babas: ["films"], input: {}, output: { array: "string" }, source: run("list") }),
    "films.cut": tool({ description: "Cut", consequence: { destroys: "The long version is lost." }, babas: ["films"], input: {}, output: "string", source: run("cut") }),
  },
} satisfies Package
`
)
await writeFile(
  join(filmsPackage, "babas", "films", "main.tsx"),
  `// Lists films, tries to cut one, edits its title against another person and leads to another site.
import { useState } from "react"
import { Action, Button, Form, Menu, client, mount, useResource, voss } from "voss"
import type skill from "../../tools/index.ts"
const tools = client<typeof skill>()
function Films() {
  const films = useResource(() => tools.films.list())
  const [editing, edit] = useState(false)
  const [title, setTitle] = useState("Harbor lights")
  return <>
    <p>{films.data?.join(", ")}</p>
    <Action run={() => tools.films.cut()} consequence={tools.films.cut.consequence}>Cut</Action>
    <Menu label="Film" actions={[{ label: "Cut in half", consequence: tools.films.cut.consequence, confirm: { detail: "42 minutes are lost." } }]} />
    <Action run={async () => { throw Error("The film is in use") }}>Move</Action>
    <Button onClick={() => voss.open("http://127.0.0.1:9/film")}>Site</Button>
    <Button onClick={() => edit(true)}>Rename</Button>
    <p>{"Titled " + title}</p>
    {editing && <Form id="film" title="Film" fields={{ title: { label: "Title", value: title } }} onClose={() => edit(false)}
      save={async (now, was) => {
        if (!now.title) throw Error("A film needs a title")
        if (was.title === "Harbor lights") return { changed: { title: "Harbor at night" } }
        setTitle(now.title)
      }} />}
  </>
}
mount(<Films />)
`
)
await buildTools(filmsPackage, { grants: join(data, "grants"), scope: "studio-18" }, ["command"])
// A package that shows a picture of its project and a page of another server, with a tree beside them.
/** As what the browser asked for something there, and whether the cookie of Voss ever came along. Its value stays unread. */
const previewed = { as: new Set<string | null>(), withCookie: false }
const preview = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(request) {
    previewed.as.add(request.headers.get("sec-fetch-dest"))
    previewed.withCookie ||= /\bvoss_/.test(request.headers.get("cookie") ?? "")
    if (new URL(request.url).pathname === "/still.svg")
      return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="2"/>', {
        headers: { "Content-Type": "image/svg+xml" },
      })
    return new Response(
      `<script>addEventListener("message", (e) => { document.title = e.data; parent.postMessage("heard " + e.data, "*") })</script>Playing`,
      { headers: { "Content-Type": "text/html" } }
    )
  },
})
const stagePackage = join(films, "skills", "stage")
await mkdir(join(stagePackage, "tools"), { recursive: true })
await mkdir(join(stagePackage, "babas", "stage"), { recursive: true })
await mkdir(join(stagePackage, "babas", "cut"), { recursive: true })
await mkdir(join(stagePackage, "babas", "reel"), { recursive: true })
await mkdir(join(films, "shots", "harbor"), { recursive: true })
await writeFile(
  join(films, "shots", "harbor", "dawn.svg"),
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>'
)
await writeFile(
  join(stagePackage, "tools", "index.ts"),
  `// What the stage of the fixture may show.
import { tool, type Package } from "@voss/tools"
export default {
  babas: { stage: { title: "Stage", files: ["shots"], origins: ["http://127.0.0.1:*"] }, cut: { title: "Cut", origins: ["http://127.0.0.1:*"] }, reel: { title: "Reel" } },
  tools: { "stage.read": tool({ description: "Read", babas: ["stage"], input: {}, output: "number", source: { kind: "none" } }, () => 1) },
} satisfies Package
`
)
await writeFile(
  join(stagePackage, "babas", "stage", "main.tsx"),
  `// A tree of shots beside a page of another server.
import { useRef, useState } from "react"
import { Button, Custom, Outline, Page, Split, Toolbar, Tree, field, fileTree, mount, update, useFrame } from "voss"
import type { PageHandle } from "voss"
const items = fileTree([{ path: "harbor/dawn.svg" }, { path: "harbor/night.svg" }, { path: "lake/noon.svg" }])
function Stage() {
  const shot = field(useFrame(), "shot")
  const page = useRef<PageHandle>(null)
  const [heard, hear] = useState("")
  return <Split levels={[
    { show: () => ({ title: "Shots", side: <Outline><Tree id="shots" label="Shots" items={items} selected={shot} onSelect={(shot) => update({ shot })}
      menu={(id) => [{ label: "Show " + id, run: () => update({ shot: id }) }]} /></Outline> }) },
    { fields: ["shot"], show: () => ({ title: shot,
      toolbar: <Toolbar label="Playback"><Button onClick={() => page.current!.send(shot)}>Tell</Button><span>{heard}</span></Toolbar>,
      work: <Custom><img alt="Shot" src={"files/shots/" + shot} /><Page ref={page} title="Preview" url="${preview.url}" size={{ width: 390, height: 844 }} onMessage={(m) => hear(String(m))} /></Custom> }) },
  ]} />
}
mount(<Stage />)
`
)
await writeFile(
  join(stagePackage, "babas", "cut", "main.tsx"),
  `// A page of another server as the work of a Studio, with more controls or something wrong in the dock on request.
import { useState } from "react"
import { Captions, Film, Volume2 } from "lucide-react"
import { Button, Field, Input, List, Outline, Page, Properties, Row, Rows, Segmented, Select, Stage, Strip, Studio, Toolbar, Tree, field, mount, update, useDraft, useFrame } from "voss"
function Cut() {
  const frame = useFrame()
  const [find, setFind] = useState("")
  const [place, setPlace] = useState("Harbor")
  const [draft, keep, , { changed, saved }] = useDraft("place", place)
  const [loads, setLoads] = useState(0)
  const rows = <Rows>{["dawn", "noon"].map((id) => <Row key={id} id={id} title={id} selected={id === field(frame, "shot")} onOpen={() => update({ shot: id })} />)}</Rows>
  const frames = <><Input aria-label="Frame" className="w-80" /><Button onClick={() => update({ shot: "noon" })}>Last shot</Button></>
  return <Studio levels={[
    { show: () => ({ title: "Harbor", scope: <Select label="Film" value="harbor" onChange={() => {}} options={[{ value: "harbor", label: "Harbor" }]} />,
      side: <Outline top={<><Input aria-label="Find" value={find} onChange={(e) => setFind(e.target.value)} /><Segmented label="Show" value="scenes" onChange={() => {}} options={[{ value: "scenes", label: "Scenes", icon: Film }, { value: "subtitles", label: "Subtitles", icon: Captions }, { value: "recordings", label: "Recordings", icon: Volume2 }]} /></>}><Tree id="cut" label="Scenes" empty="Nothing found" items={[{ id: "rope", title: "The rope" }, { id: "wall", title: "The long walk along the harbor wall", value: "16 shots of it" }].filter((s) => s.title.includes(find))} selected={field(frame, "scene")} onSelect={(scene) => update({ scene })} /></Outline> }) },
    { fields: ["scene"], leave: { shot: null }, show: () => ({ title: "The rope", detail: "loaded " + loads,
      toolbar: field(frame, "tools") === "bar" && <Toolbar label="Frames"><Button icon={Film}>Mark the frame</Button><Button icon={Volume2}>Mute the frame</Button>{frames}</Toolbar>,
      actions: <>{field(frame, "tools") === "header" && frames}<Button onClick={() => update({ view: field(frame, "view") ? null : "takes", take: null })}>Takes</Button></>,
      work: field(frame, "view") && <List><Rows>{["one", "two"].map((id) => <Row key={id} id={id} title={"Take " + id} selected={id === field(frame, "take")} onOpen={() => update({ take: id })} />)}</Rows></List>,
      stage: <Stage><Page title="Preview" url="${preview.url}" size={{ width: 390, height: 844 }} onLoad={() => setLoads((n) => n + 1)} /></Stage>,
      inspector: <Properties title="Shot" actions={changed && <Button onClick={() => { saved(draft); setTimeout(() => setPlace(draft), 50) }}>Save</Button>}><Field label="Place"><Input value={draft} onChange={(e) => keep(e.target.value)} /></Field></Properties>,
      dock: field(frame, "wrong") ? <List>{rows}</List> : <Strip>{rows}</Strip> }) },
    { fields: ["take"], show: () => ({ title: "Take", beside: true, inspector: <Properties title={"About " + field(frame, "take")} /> }) },
    { fields: ["note"], open: false, show: () => ({ title: "Note" }) },
  ]} />
}
mount(<Cut />)
`
)
await writeFile(
  join(stagePackage, "babas", "reel", "main.tsx"),
  `// A Studio whose side, work and inspector are each longer than the screen and have tools of their own.
import { Button, Input, List, Outline, Properties, Row, Rows, SearchField, Studio, Toolbar, Tree, field, mount, update, useFrame } from "voss"
const many = (word: string) => Array.from({ length: 60 }, (_, i) => ({ id: word[0]!.toLowerCase() + (i + 1), title: word + " " + (i + 1) + (i === 1 ? " along the whole length of the harbor wall" : "") }))
const found = (word: string, query: string) => many(word).filter((one) => one.title.includes(query))
function Reel() {
  const frame = useFrame()
  const scene = field(frame, "scene")
  const rows = (word: string, query = "") => <Rows>{found(word, query).map((one) => <Row key={one.id} {...one} onOpen={() => {}} />)}</Rows>
  return <Studio levels={[
    { show: () => ({ title: "Reel",
      side: <Outline top={<SearchField searchID="find-scene" placeholder="Find a scene" search={field(frame, "find")} onSearch={(find) => update({ find })} />}>
        <Tree id="reel" label="Scenes" items={found("Scene", field(frame, "find"))} selected={scene} onSelect={(scene) => update({ scene })}
          menu={(id) => [{ label: "Note " + id, run: () => update({ note: id }) }]} /></Outline> }) },
    { fields: ["scene"], show: () => ({ title: "Lines", toolbar: <Toolbar label="Lines"><Input aria-label="Length" style={{ width: 288 }} /><Button>Newest</Button></Toolbar>,
      work: <List top={<SearchField searchID="find-line" placeholder="Find a line" search={field(frame, "line")} onSearch={(line) => update({ line })} />}>{rows("Line", field(frame, "line"))}</List>,
      inspector: <Properties title="Remarks" top={<Toolbar label="Remarks"><Button>Add a remark</Button></Toolbar>}>{rows("Remark")}</Properties> }) },
  ]} />
}
mount(<Reel />)
`
)
await buildTools(stagePackage, { grants: join(data, "grants"), scope: "studio-18" }, ["origins"])
// Exercise every installed layout without writing to the source directory.
for (const layout of ["column", "reader"]) {
  const copy = join(data, "skills", "fixture", "babas", layout)
  await mkdir(copy, { recursive: true })
  for (const name of ["main.tsx", "views.json"])
    await copyFile(join(import.meta.dir, "../skills/babavoss/assets", layout, name), join(copy, name))
}
// Agent threads come from a small T3 Code history, never from the one on this machine.
const threads = join(data, "threads.sqlite")
{
  const db = new Database(threads)
  db.run("create table projection_projects(project_id, workspace_root)")
  db.run("create table orchestration_v2_projection_threads(thread_id, project_id, title, default_provider, deleted_at)")
  db.run("create table orchestration_v2_projection_runs(run_id, provider)")
  db.run("create table orchestration_v2_projection_nodes(node_id, started_at, completed_at)")
  db.run(
    "create table orchestration_v2_projection_turn_items(thread_id, run_id, node_id, type, status, updated_at, payload_json)"
  )
  db.run("insert into projection_projects values('p', ?)", [process.cwd()])
  db.run("insert into orchestration_v2_projection_threads values('t', 'p', 'Port the reader', 'claudeAgent', null)")
  const item = db.prepare(
    "insert into orchestration_v2_projection_turn_items values('t', null, null, 'command_execution', ?, ?, ?)"
  )
  const now = new Date().toISOString()
  item.run("completed", now, "{}")
  item.run(
    "failed",
    now,
    JSON.stringify({ input: "cat private-command", exitCode: 1, output: "cat: x: No such file or directory" })
  )
  db.close()
}
const https = process.env.TEST_HTTPS === "1"
const browserEnv = https ? testBrowserHome(data) : process.env
const proc = Bun.spawn(["./dist/voss", "serve"], {
  env: {
    ...process.env,
    PATH: data + ":" + process.env.PATH,
    BABAVOSS_DATA: data,
    BABAVOSS_PORT: "0",
    VOSS_THREADS: threads,
  },
  stdout: "pipe",
  stderr: "inherit",
})
try {
  const { value } = await proc.stdout.getReader().read()
  const origin = new URL(new TextDecoder().decode(value).split(" ")[1]!).origin
  assert.match(origin, https ? /^https:\/\/voss\.localhost:\d+$/ : /^http:\/\/voss\.localhost:\d+$/)
  /** Where older links lead. Beside HTTPS that address has a port that nobody prints, so the checks go straight to Voss. */
  const former = https ? origin : origin.replace("voss.localhost", "127.0.0.1")
  if (!https) {
    // It answers with the way to the new address, and no token counts there.
    for (const method of ["GET", "HEAD"]) {
      const led = await fetch(former + "/studio-18/stage?shot=harbor%2Fdawn.svg&x=a+b", { method, redirect: "manual" })
      assert(led.status >= 300 && led.status < 400, method + " " + led.status)
      assert.equal(led.headers.get("location"), origin + "/studio-18/stage?shot=harbor%2Fdawn.svg&x=a+b")
    }
    const headers = {
      "X-Voss": "1",
      Origin: former,
      Authorization: "Bearer " + (await readFile(join(data, "voss.token"), "utf8")).trim(),
    }
    const login = await fetch(former + "/_/login", { method: "POST", redirect: "manual", headers })
    assert(login.status >= 400 && !login.headers.has("set-cookie"), "A login at the former address: " + login.status)
    // The installer of 0.99.0 takes these three for a Voss that runs.
    const answers = ["/_/health", "/", "/_/api/apps"].map((path) =>
      fetch(former + path, { redirect: "manual", headers })
    )
    assert.deepEqual(
      (await Promise.all(answers)).map((answer) => answer.status),
      [200, 200, 401]
    )
  }
  const browser = await chromium.launch({
    env: browserEnv,
    ignoreDefaultArgs: ["--hide-scrollbars"],
    executablePath: process.env.CHROME || Bun.which("google-chrome-stable") || Bun.which("google-chrome") || undefined,
  })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(15000)
    const errors: string[] = []
    page.on("console", (event) => {
      if (event.type() === "error" && event.text().includes("Content Security Policy")) errors.push(event.text())
    })
    page.on("pageerror", (e) => errors.push(e.message))
    page.on("response", (response) => {
      if (response.url().endsWith("/_/access") && response.status() === 403) return
      // The access page asks whether the browser is let in already.
      if (response.url().endsWith("/_/access") && response.request().method() === "HEAD" && response.status() === 401)
        return
      if (response.status() >= 400)
        errors.push([response.status(), response.url(), response.request().postData()].join(" "))
    })
    // The switcher stands beside the body, in a root of its own.
    const baba = page.locator("body")
    const bounds = async (target: ReturnType<typeof page.locator>) => {
      await target.waitFor()
      return target.evaluate(async (el) => {
        await document.fonts.ready
        const { x, y, width, height } = el.getBoundingClientRect()
        return [x, y, width, height, el.clientWidth]
      })
    }
    const edges = async (target: ReturnType<typeof page.locator>) => {
      const [x, y, width, height] = await bounds(target)
      return { left: x!, top: y!, right: x! + width!, bottom: y! + height! }
    }
    const meet = (a: number, b: number) => Math.abs(a - b) < 1
    /** The icons that a row of a tree shows once they stand still. */
    const glyphs = (row: ReturnType<typeof page.locator>) =>
      row.evaluate(async (row) => {
        // The fade of a long name follows its scroll range and never ends.
        const timed = row.getAnimations({ subtree: true }).filter((a) => a.timeline instanceof DocumentTimeline)
        await Promise.allSettled(timed.map((a) => a.finished))
        return [...row.querySelectorAll("svg")]
          .filter((svg) => svg.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
          .map((svg) => svg.innerHTML)
      })
    /** How far the pixels of a part that scrolls are from its middle, at some distance from its start and its end. */
    const contrast = async (
      pane: ReturnType<typeof page.locator>,
      { across = false, place, start = 2 }: { across?: boolean; place: number; start?: number }
    ) => {
      await pane.evaluate(
        async (pane, { across, place }) => {
          pane.style.background = "rgb(255 0 0)"
          for (const child of pane.children) (child as HTMLElement).style.visibility = "hidden"
          // Only the fade is read, so what passes from one look to another arrives at once.
          for (const a of pane.getAnimations({ subtree: true })) if (a.timeline instanceof DocumentTimeline) a.finish()
          if (across) pane.scrollLeft = (pane.scrollWidth - pane.clientWidth) * place
          else pane.scrollTop = (pane.scrollHeight - pane.clientHeight) * place
          for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
        },
        { across, place }
      )
      const shot = (await pane.screenshot()).toString("base64")
      return pane.evaluate(
        async (pane, { across, start, shot }) => {
          const image = await createImageBitmap(new Blob([Uint8Array.from(atob(shot), (c) => c.charCodeAt(0))]))
          const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d")!
          canvas.drawImage(image, 0, 0)
          const [width, height] = [pane.clientWidth, pane.clientHeight]
          const long = across ? width : height
          const at = (along: number) => [
            ...canvas.getImageData(across ? along : width / 2, across ? height / 2 : along, 1, 1).data,
          ]
          const middle = at(long / 2)
          return [at(start), at(long - 3)].map((end) => Math.max(...end.map((v, i) => Math.abs(v - middle[i]!))))
        },
        { across, start, shot }
      )
    }
    /** Whether a part that scrolls fades at its start and at its end, at a place from 0 to 1. */
    const fades = async (pane: ReturnType<typeof page.locator>, across: boolean, place: number) =>
      (await contrast(pane, { across, place })).map((far) => far > 8)
    /** The largest difference between two pictures of one size, in one color of one pixel. */
    const apart = (one: Buffer, other: Buffer) =>
      page.evaluate(
        async (shots) => {
          const [a, b] = await Promise.all(
            shots.map(async (shot) => {
              const image = await createImageBitmap(new Blob([Uint8Array.from(atob(shot), (c) => c.charCodeAt(0))]))
              const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d")!
              canvas.drawImage(image, 0, 0)
              return canvas.getImageData(0, 0, image.width, image.height).data
            })
          )
          return a!.reduce((far, value, i) => Math.max(far, Math.abs(value - b![i]!)), 0)
        },
        [one.toString("base64"), other.toString("base64")]
      )
    /** How the scrollbar of a part looks: whether anything is drawn in its room, and at the two ends of that room. */
    const scrollbar = async (pane: ReturnType<typeof page.locator>, across: boolean) => {
      const clip = await pane.evaluate((pane: HTMLElement, across) => {
        const { left, top, right, bottom } = pane.getBoundingClientRect()
        const room = (across ? pane.offsetHeight - pane.clientHeight : pane.offsetWidth - pane.clientWidth) || 8
        return across
          ? { x: left, y: bottom - room, width: right - left, height: room }
          : { x: right - room, y: top, width: room, height: bottom - top }
      }, across)
      const shot = (await page.screenshot({ clip })).toString("base64")
      return page.evaluate(
        async ({ across, shot }) => {
          const image = await createImageBitmap(new Blob([Uint8Array.from(atob(shot), (c) => c.charCodeAt(0))]))
          const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d")!
          canvas.drawImage(image, 0, 0)
          const long = across ? image.width : image.height
          // The outermost pixels can belong in part to what stands beside it.
          const drawn = (from: number, to: number) => {
            const wide = (across ? image.height : image.width) - 2
            const { data } = across
              ? canvas.getImageData(from, 1, to - from, wide)
              : canvas.getImageData(1, from, wide, to - from)
            return [0, 1, 2].some((channel) => {
              const all = data.filter((_, i) => i % 4 === channel)
              return Math.max(...all) - Math.min(...all) > 6
            })
          }
          return { shown: drawn(1, long - 1), ends: drawn(1, 12) || drawn(long - 12, long - 1) }
        },
        { across, shot }
      )
    }
    /** Where the name of a row starts in it. */
    const nameAt = (row: ReturnType<typeof page.locator>) =>
      row.evaluate(async (row) => {
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
        const name = document.createRange()
        name.selectNodeContents(document.createTreeWalker(row, NodeFilter.SHOW_TEXT).nextNode()!)
        return name.getBoundingClientRect().left - row.getBoundingClientRect().left
      })
    /**
     * Follows the name of a row from where it rests, for a number of turns or for `time`. It turns when it goes, when it
     * comes back and when it goes again. Says when it first went and how far.
     */
    const follow = (row: ReturnType<typeof page.locator>, rest: number, until: { turns: number } | { time: number }) =>
      row.evaluate(
        async (row, { rest, until }) => {
          const started = performance.now()
          // `last` is the farthest place since it turned.
          let [began, far, turns, last] = [0, 0, 0, rest]
          for (;;) {
            await new Promise(requestAnimationFrame)
            const passed = performance.now() - started
            const name = document.createRange()
            name.selectNodeContents(document.createTreeWalker(row, NodeFilter.SHOW_TEXT).nextNode()!)
            const at = name.getBoundingClientRect().left - row.getBoundingClientRect().left
            far = Math.max(far, Math.abs(at - rest))
            const gone = turns % 2 === 1
            if (gone ? at > last + 4 : at < last - 4) {
              began ||= passed
              turns++
              last = at
            } else last = gone ? Math.min(last, at) : Math.max(last, at)
            if ("time" in until ? passed > until.time : turns >= until.turns) return { began, far }
            if (passed > 15000) throw Error("The name stays, turns: " + turns)
          }
        },
        { rest, until }
      )
    /** Measures in one step, once the layout has settled, the tools over a part and what lies under them. */
    const tools = (scope: ReturnType<typeof page.locator>, scrollTo?: number) =>
      scope.evaluate(async (scope, scrollTo) => {
        const body = scope.matches("[data-tools-body]") ? scope : scope.querySelector("[data-tools-body]")!
        const pane = body.querySelector("[data-tools-pane]")!
        if (scrollTo !== undefined) pane.scrollTop = scrollTo
        // A button that the pointer has just left would still change its color.
        for (const a of scope.getAnimations({ subtree: true })) if (a.timeline instanceof DocumentTimeline) a.finish()
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
        const box = (e: Element) => {
          const { left, top, right, bottom } = e.getBoundingClientRect()
          return { left, top, right, bottom }
        }
        const overlay = body.querySelector(":scope > [data-tools-overlay]")!
        const bar = box(overlay)
        const rows = [...pane.querySelectorAll("[data-object]")].map(box)
        const controls = [...overlay.querySelectorAll("button, input")].filter((e) =>
          e.checkVisibility({ visibilityProperty: true })
        )
        return {
          bar,
          body: box(body),
          pane: box(pane),
          first: rows[0]!.top,
          under: rows.filter((row) => row.top < bar.bottom && row.bottom > bar.top).length,
          controls: controls.map(box),
          bordered: [overlay, ...overlay.querySelectorAll<HTMLElement>("*")].some((e) => {
            const { borderTopWidth, borderTopColor } = getComputedStyle(e)
            const whole = e.getBoundingClientRect().height >= overlay.getBoundingClientRect().height - 1
            return whole && parseFloat(borderTopWidth) > 0 && borderTopColor !== "rgba(0, 0, 0, 0)"
          }),
          // What lies under it takes no press that is meant for a control.
          onTop: controls.every((e) => {
            const { left, top, width, height } = e.getBoundingClientRect()
            return overlay.contains(document.elementFromPoint(left + width / 2, top + height / 2))
          }),
        }
      }, scrollTo)
    const noOverflow = async () => {
      for (const frame of page.frames()) {
        if (frame !== page.mainFrame() && !(await (await frame.frameElement()).isVisible())) continue
        const size = await frame.evaluate(async () => {
          await document.fonts.ready
          // A layout measures its place in the frame after a new size, and has drawn itself in the next one.
          for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
          const main = document.querySelector("main")
          return [
            document.documentElement.scrollWidth,
            innerWidth,
            main?.scrollWidth ?? 0,
            main?.clientWidth ?? 0,
          ] as const
        })
        assert(size[0] <= size[1] && size[2] <= size[3], "Unexpected horizontal scrolling at " + size[1])
      }
    }
    await page.goto(origin)
    const access = page.getByRole("button", { name: "Request access" })
    const tokenOption = page.getByRole("button", { name: "Use an access token" })
    const tokenInput = page.getByLabel("Access token", { exact: true })
    const identity = page.getByRole("heading", { name: "Baba Voss" })
    for (const colorScheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme })
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: width === 320 ? 480 : 720 })
        const resting = await bounds(identity)
        const [x, y, w, h] = await bounds(access)
        assert(Math.abs(x! + w! / 2 - width / 2) < 1 && y! > 0 && h! >= 44)
        await tokenOption.click()
        assert(await tokenInput.evaluate((el) => document.activeElement === el))
        assert.deepEqual(await bounds(identity), resting)
        const hint = await bounds(page.getByText("voss token", { exact: true }))
        assert(hint[1]! > y! + h! && hint[1]! < y! + h! + 32)
        await noOverflow()
        await page.keyboard.press("Escape")
        await access.waitFor()
        assert.deepEqual(await bounds(identity), resting)
        assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight))
      }
    }
    assert(!(await Bun.file(join(data, "prompt")).exists()))
    // Hold one request in the browser so cancellation never reaches the desktop.
    const pending = Promise.withResolvers<void>()
    await page.route(
      "**/_/access",
      async (route) => {
        await pending.promise
        await route.abort()
      },
      { times: 1 }
    )
    const beforeRequest = await bounds(identity)
    await access.click()
    await page.getByText(/^\d{6}$/).waitFor()
    assert.deepEqual(await bounds(identity), beforeRequest)
    await page.keyboard.press("Escape")
    await access.waitFor()
    pending.resolve()
    assert(!(await Bun.file(join(data, "prompt")).exists()))
    const denied = page.waitForRequest((r) => r.url().endsWith("/_/access"))
    await access.click()
    const number = (await denied).headers()["x-voss-request"]
    assert(number && /^\d{6}$/.test(number))
    const denial = await bounds(page.getByText(/Access denied/))
    assert(denial[1]! > (await bounds(access))[1]!)
    assert.deepEqual(await bounds(identity), beforeRequest)
    assert((await readFile(join(data, "prompt"), "utf8")).includes(number))
    await writeFile(choice, "remember")
    await access.click()
    await baba.getByText("Module", { exact: true }).waitFor()
    const switchView = page.locator("#switch")
    const stack = page.getByRole("navigation", { name: "Open babas" })
    const reveal = async () => {
      await switchView.click()
      await stack.waitFor()
    }
    const middle = (box: number[]) => [box[0]! + box[2]! / 2, box[1]! + box[3]! / 2] as const
    const hold = async () => {
      await page.mouse.move(...middle(await bounds(switchView)))
      await page.mouse.down()
      await stack.waitFor()
      await page.waitForFunction(() =>
        document
          .querySelector("voss-switcher")!
          .shadowRoot!.getAnimations()
          // The fade of a long name follows its scroll range and never ends.
          .every((a) => a.playState !== "running" || !(a.timeline instanceof DocumentTimeline))
      )
    }
    /** Holds the avatar, drags to an entry and releases there. */
    const pick = async (name: string | RegExp) => {
      await hold()
      await page.mouse.move(...middle(await bounds(stack.getByRole("link", { name }).last())), { steps: 4 })
      await page.mouse.up()
      await stack.waitFor({ state: "detached" })
    }
    const menu = async (name: string | RegExp) => {
      await switchView.click({ button: "right" })
      await page.getByRole("menuitem", { name }).click()
    }
    const editPin = () => menu(/^(Pin view|Edit pin)$/)
    const mark = await bounds(switchView)
    assert.deepEqual((await bounds(baba)).slice(0, 4), [0, 0, 1280, 720])
    assert(mark[0]! <= 20 && mark[1]! > 640 && mark[3]! >= 36)
    // Resting on the avatar shows nothing. Holding it opens the stack with the active entry under the pointer.
    await switchView.hover()
    const pressed = performance.now()
    await hold()
    assert(performance.now() - pressed >= 400, "The stack left no time to start a drag")
    const active = await bounds(stack.locator("[aria-current]"))
    assert.equal(middle(active)[1], middle(mark)[1])
    assert(active[0]! < middle(mark)[0] && active[0]! + active[2]! > middle(mark)[0])
    // Leaving the stack cancels the choice. A release in place keeps it open until the focus leaves.
    await page.mouse.move(700, 300, { steps: 4 })
    assert.equal(await stack.locator("[data-aimed]").count(), 0)
    await page.mouse.up()
    await stack.waitFor({ state: "detached" })
    assert.equal(page.url(), origin + "/")
    await hold()
    await page.mouse.up()
    assert.equal(await switchView.getAttribute("aria-expanded"), "true")
    await page.mouse.click(1274, 714)
    await stack.waitFor({ state: "detached" })
    await reveal()
    await page.keyboard.press("Escape")
    await stack.waitFor({ state: "detached" })
    // Dragging at once moves the avatar and opens nothing. Escape puts it back.
    const drag = async (x: number, y: number) => {
      await page.mouse.move(...middle(await bounds(switchView)))
      // Sent together, so that a slow round trip never becomes a hold.
      await Promise.all([page.mouse.down(), page.mouse.move(x, y, { steps: 4 })])
    }
    await drag(600, 300)
    assert.deepEqual(middle(await bounds(switchView)).map(Math.round), [600, 300])
    assert.equal(await stack.count(), 0)
    await page.keyboard.press("Escape")
    await page.mouse.up()
    assert.deepEqual(await bounds(switchView), mark)
    assert.equal(await switchView.getAttribute("aria-expanded"), "false")
    await drag(600, 300)
    await page.mouse.up()
    // The click that Chrome sends after a tap must not reach the entry that has just appeared under the finger.
    const touch = await page.context().newCDPSession(page)
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 600, y: 300 }] })
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await stack.waitFor()
    await page.keyboard.press("ArrowDown")
    assert.equal(await switchView.getAttribute("aria-expanded"), "true")
    await page.keyboard.press("Escape")
    await stack.waitFor({ state: "detached" })
    await drag(1279, 1)
    await page.mouse.up()
    assert.equal(await stack.count(), 0)
    const dragged = await bounds(switchView)
    assert(dragged[0]! > 1200 && dragged[1]! <= 20)
    await page.reload()
    await baba.getByText("Module", { exact: true }).waitFor()
    assert.deepEqual(await bounds(switchView), dragged)
    await page.setViewportSize({ width: 320, height: 480 })
    const small = await bounds(switchView)
    assert(small[0]! + small[2]! <= 320 && small[1]! >= 0)
    await switchView.press("ArrowLeft")
    assert((await bounds(switchView))[0]! < small[0]!)
    await switchView.click({ button: "right" })
    await page.getByRole("menuitem", { name: "Reset position" }).click()
    await page.setViewportSize({ width: 1280, height: 720 })
    assert.deepEqual(await bounds(switchView), mark)
    if (https) {
      const cookies = await page.context().cookies(origin)
      assert(cookies.some((c) => c.name.startsWith("__Host-") && c.secure && c.httpOnly && c.sameSite === "Strict"))
    }
    await baba.getByText("Module", { exact: true }).click()
    await baba.getByText("Loaded module").waitFor()
    // A view without a description uses the baba title. The duplicate label must not widen the HUD.
    await page.setViewportSize({ width: 390, height: 844 })
    await noOverflow()
    assert.equal((await bounds(page.locator("html")))[2], 390)
    await baba.evaluate(async () => {
      if ("agent" in window.voss) throw Error("Unexpected agent interface")
      await window.voss.hud.describe({
        title: "Module",
        attention: [{ key: "missing", reason: "Check missing document", url: "/personal/column?document=deleted" }],
      })
    })
    await page.locator('#switch[aria-label*="Needs attention"]').waitFor()
    await menu("Check missing document")
    await page.waitForURL("**/column?document=deleted")
    await page.setViewportSize({ width: 1280, height: 720 })
    await baba.getByText("No longer here").waitFor()
    await baba.getByRole("button", { name: "Back to Projects" }).click()
    await page.waitForURL("**/personal/column")
    // A program of the project answers, refuses in its own words, and its file reaches the open baba by itself.
    await page.goto(origin + "/studio-18/films")
    await baba.getByText("Harbor", { exact: true }).waitFor()
    await writeFile(join(films, "films.json"), '["Harbor","North Ridge"]')
    await baba.getByText("Harbor, North Ridge", { exact: true }).waitFor()
    // An answer shows although a newer read is still out, or changes in a row would hold the view back.
    const overtaken = Promise.withResolvers<void>()
    const newest = Promise.withResolvers<void>()
    let reads = 0
    await page.route("**/_/page/run", async (route) => {
      if (route.request().postDataJSON().op === "invoke") {
        if (++reads > 1) overtaken.resolve()
        await (reads > 1 ? newest : overtaken).promise
      }
      await route.continue()
    })
    await writeFile(join(films, "films.json"), '["Harbor","North Ridge","Tide"]')
    await page.waitForRequest((r) => r.url().endsWith("/_/page/run") && r.postDataJSON().op === "invoke")
    await baba.evaluate(() => window.dispatchEvent(new Event("voss:changed")))
    await baba.getByText("Harbor, North Ridge, Tide", { exact: true }).waitFor()
    newest.resolve()
    await page.unrouteAll({ behavior: "wait" })
    await writeFile(join(films, "films.json"), '["Harbor","North Ridge"]')
    await baba.getByText("Harbor, North Ridge", { exact: true }).waitFor()
    await baba.getByRole("button", { name: "Cut" }).click()
    const question = baba.getByRole("dialog", { name: "Cut?" })
    await question.getByText("The long version is lost.").waitFor()
    await question.getByRole("button", { name: "Cut" }).click()
    await question.getByRole("alert").getByText("The baba cannot cut a locked film", { exact: true }).waitFor()
    await question.getByRole("button", { name: "Cancel" }).click()
    await baba.getByRole("button", { name: "Move" }).click()
    await baba.getByRole("alert").getByText("The film is in use").waitFor()
    await baba.press("Escape")
    // A form shows a refusal, keeps what was typed when it closes, and shows another person's text before replacing it.
    await baba.getByRole("button", { name: "Rename" }).click()
    const form = baba.getByRole("dialog", { name: "Film" })
    const text = form.getByRole("textbox", { name: "Title" })
    await text.fill("")
    await text.press("Enter")
    await form.getByRole("alert").getByText("A film needs a title").waitFor()
    await text.fill("Harbor dawn")
    await text.press("Escape")
    await form.waitFor({ state: "detached" })
    await baba.getByRole("button", { name: "Rename" }).click()
    assert.equal(await text.inputValue(), "Harbor dawn")
    await form.getByRole("button", { name: "Save" }).click()
    await form.getByText("Harbor at night").waitFor()
    await form.getByRole("button", { name: "Replace" }).click()
    await baba.getByText("Titled Harbor dawn", { exact: true }).waitFor()
    // Another site opens beside Voss.
    const site = page.waitForEvent("popup")
    await baba.getByRole("button", { name: "Site" }).click()
    await (await site).close()
    assert.equal(new URL(page.url()).pathname, "/studio-18/films")
    // The tree answers to the keys, and what it opens stands beside it.
    await page.goto(origin + "/studio-18/stage")
    const shots = baba.getByRole("tree", { name: "Shots" })
    const harbor = shots.getByRole("treeitem", { name: "harbor" })
    const shut = await glyphs(harbor)
    await shots.focus()
    await page.keyboard.press("ArrowRight")
    await harbor.and(baba.locator("[aria-expanded=true]")).waitFor()
    // A folder has one icon, and it says whether the folder is open.
    const opened = await glyphs(harbor)
    assert.deepEqual([shut.length, opened.length], [1, 1])
    assert.notEqual(opened[0], shut[0])
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Enter")
    await page.waitForURL("**/studio-18/stage?shot=harbor%2Fdawn.svg")
    assert.equal(await shots.evaluate((tree) => tree === document.activeElement), true)
    // The picture comes from the project, and the page of the other server hears and answers.
    const picture = baba.getByRole("img", { name: "Shot" })
    await picture.waitFor()
    await picture.evaluate((img: HTMLImageElement) => img.decode())
    assert.equal(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth), 40)
    await baba.frameLocator("iframe").getByText("Playing").waitFor()
    await baba.getByRole("button", { name: "Tell" }).click()
    await baba.getByText("heard harbor/dawn.svg").waitFor()
    // The cookie that opens Voss stays with Voss, whatever a baba shows from another port of this computer.
    for (const kind of ["img", "video"] as const)
      await baba.evaluate(
        (_, [kind, url]) =>
          new Promise<void>((resolve) => {
            const media = document.createElement(kind)
            // The video is none, so it ends with an error once the answer is there.
            media.onload = media.onerror = () => resolve()
            media.src = url
          }),
        [kind, preview.url + "still.svg"] as const
      )
    assert.deepEqual([...previewed.as].sort(), ["iframe", "image", "video"])
    assert(!previewed.withCookie, "A preview got the cookie of Voss")
    const ofVoss = async (url: string) =>
      (await page.context().cookies(url)).filter((c) => /^(__Host-)?voss_/.test(c.name) && c.httpOnly).length
    assert.deepEqual([await ofVoss(origin), await ofVoss(preview.url.href)], [1, 0])
    // Typing finds a row, and a right click offers what can be done with it.
    await shots.focus()
    await page.keyboard.type("lake")
    await page.keyboard.press("ArrowRight")
    await baba.getByRole("treeitem", { name: "noon.svg" }).click({ button: "right" })
    await baba.getByRole("menuitem", { name: "Show lake/noon.svg" }).click()
    await baba.getByRole("heading", { level: 1, name: "lake/noon.svg" }).waitFor()
    // The side hides and comes back. Beside a chat it takes turns with the stage.
    await page.keyboard.press("Control+b")
    await shots.waitFor({ state: "hidden" })
    await baba.getByRole("button", { name: "Show the side" }).click()
    await shots.waitFor()
    await page.setViewportSize({ width: 400, height: 800 })
    await shots.waitFor({ state: "hidden" })
    await baba.getByRole("button", { name: "Back to Shots" }).click()
    await shots.waitFor()
    assert.equal(await shots.getByRole("treeitem", { name: "noon.svg" }).count(), 1)
    await page.setViewportSize({ width: 1280, height: 720 })
    // A Studio shows its slots beside each other, and the work stays loaded while they take turns.
    await page.goto(origin + "/studio-18/cut")
    await baba.getByRole("treeitem", { name: "The rope" }).click()
    const place = baba.getByLabel("Place")
    await place.waitFor()
    await baba.getByText("loaded 1").waitFor()
    // The side stands beside one sheet, which holds all that belongs to the open object.
    const studio = baba.locator("[data-page-layout=Studio]")
    const side = studio.locator("> aside")
    const sheet = studio.locator("> .sheet")
    const header = sheet.locator("> header")
    const work = sheet.locator("> main")
    const inspector = sheet.getByRole("region", { name: "Inspector" })
    const dock = sheet.locator("[data-layout=Strip]")
    /** The header goes over the whole sheet, and the dock ends it under what is seen. */
    const onSheet = async (seen: ReturnType<typeof page.locator>) => {
      const [all, top, part, end] = [await edges(sheet), await edges(header), await edges(seen), await edges(dock)]
      assert(meet(top.top, all.top) && meet(top.left, all.left) && meet(top.right, all.right))
      assert(meet(part.top, top.bottom) && part.left >= all.left && part.right <= all.right)
      assert(end.top >= part.bottom && end.bottom <= all.bottom && end.left >= all.left && end.right <= all.right)
      return { all, top, part, end }
    }
    {
      const { all, top, part, end } = await onSheet(work)
      const beside = await edges(inspector)
      assert((await edges(side)).right <= all.left)
      assert(meet(beside.top, top.bottom) && meet(beside.right, all.right) && meet(beside.bottom, all.bottom))
      assert(meet(beside.left, part.right) && end.right <= beside.left)
      assert((await edges(inspector.getByRole("heading", { name: "Shot" }))).top >= top.bottom)
      assert.equal((await bounds(side.locator("> :first-child")))[3], (await bounds(header))[3])
    }
    // Only a search or a toolbar floats. What else stands over the side stays there, with nothing to fold.
    assert.equal(await baba.getByRole("button", { name: /^(Hide|Show) (side|work|inspector) tools/ }).count(), 0)
    // The button of a sidebar stays where it is.
    for (const panel of ["side", "inspector"]) {
      const hide = baba.getByRole("button", { name: "Hide the " + panel })
      const show = baba.getByRole("button", { name: "Show the " + panel })
      const edge = baba.getByRole("separator", { name: "Width of the " + panel })
      const at = await bounds(hide)
      await hide.click()
      assert.deepEqual(await bounds(show), at)
      await show.click()
      assert.deepEqual(await bounds(hide), at)
      // Its edge drags it wider, past the smallest width away, and in the same drag back.
      const out = panel === "side" ? 1 : -1
      const width = Number(await edge.getAttribute("aria-valuenow"))
      const [x, y, , height] = await bounds(edge)
      const from = x! + 4
      await page.mouse.move(from, y! + height! / 2)
      await page.mouse.down()
      await page.mouse.move(from + 40 * out, y! + height! / 2, { steps: 3 })
      assert.equal(Number(await edge.getAttribute("aria-valuenow")), width + 40)
      await page.mouse.move(from - (width - 40) * out, y! + height! / 2, { steps: 3 })
      await show.waitFor()
      assert.deepEqual(await bounds(show), at)
      await page.mouse.move(from - 20 * out, y! + height! / 2, { steps: 3 })
      await hide.waitFor()
      await page.mouse.move(from - (width - 40) * out, y! + height! / 2, { steps: 3 })
      await page.mouse.up()
      await show.waitFor()
      // The edge that is left at the border brings it back as wide as it was.
      await edge.click()
      await hide.waitFor()
      assert.equal(Number(await edge.getAttribute("aria-valuenow")), width)
    }
    // The narrowest side cuts nothing off: long names fade out, facts give way, and a choice keeps one of its words.
    const sideEdge = baba.getByRole("separator", { name: "Width of the side" })
    const inSide = async (width: number) => {
      const [x, y] = await bounds(sideEdge)
      await page.mouse.move(x! + 4, y! + 90)
      await page.mouse.down()
      await page.mouse.move(x! + 4 + width - Number(await sideEdge.getAttribute("aria-valuenow")), y! + 90, {
        steps: 3,
      })
      await page.mouse.up()
      assert.equal(Number(await sideEdge.getAttribute("aria-valuenow")), width)
      return await side.evaluate(async (aside) => {
        // What measures itself does so after the layout.
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
        const [title, fact] = aside.querySelectorAll<HTMLElement>("[data-object=wall] > span:last-child > span")
        const words = [...aside.querySelectorAll<HTMLElement>("[data-slot=segmented-item]")]
        return {
          overflows: [...aside.querySelectorAll(".pane, [data-slot=segmented]")].some(
            (e) => e.scrollWidth > e.clientWidth
          ),
          faded: ["rope", "wall"].map(
            (id) => getComputedStyle(aside.querySelector(`[data-object=${id}] .truncate`)!).maskImage !== "none"
          ),
          fact: fact!.offsetTop === title!.offsetTop,
          words: words.filter((e) => e.innerText.trim()).length,
        }
      })
    }
    assert.equal(await side.locator("> :first-child").getByLabel("Film").count(), 1)
    assert.deepEqual(await inSide(480), { overflows: false, faded: [false, false], fact: true, words: 3 })
    assert.deepEqual(await inSide(200), { overflows: false, faded: [false, true], fact: false, words: 1 })
    await sideEdge.dblclick()
    await place.fill("Lake")
    await baba.getByRole("button", { name: "Hide the inspector" }).click()
    await place.waitFor({ state: "hidden" })
    await page.setViewportSize({ width: 400, height: 800 })
    await baba.getByRole("tree", { name: "Scenes" }).waitFor({ state: "hidden" })
    await baba.getByRole("button", { name: "Show the inspector" }).click()
    assert.equal(await place.inputValue(), "Lake")
    await baba.locator("iframe").waitFor({ state: "hidden" })
    // It takes the place of the work on the same sheet.
    await onSheet(inspector)
    await baba.getByRole("button", { name: "noon" }).click()
    await page.waitForURL("**/studio-18/cut?scene=rope&shot=noon")
    await baba.getByRole("button", { name: "Hide the inspector" }).click()
    await baba.frameLocator("iframe").getByText("Playing").waitFor()
    await baba.getByText("loaded 1").waitFor()
    // What is below ends with it, also when it is not open yet.
    await baba.evaluate(() => void window.voss.frame.update({ note: "one" }))
    await page.waitForURL((url) => url.searchParams.get("note") === "one")
    await baba.getByRole("button", { name: "Back to Harbor" }).click()
    await page.waitForURL("**/studio-18/cut")
    assert.equal(await baba.getByRole("tree").evaluate((tree) => tree === document.activeElement), true)
    await page.setViewportSize({ width: 1280, height: 720 })
    // A search that leaves nothing keeps the tree, and a saved draft stays until the source has it.
    await baba.getByRole("treeitem", { name: "The rope" }).click()
    await baba.getByLabel("Find").fill("night")
    await baba.getByText("Nothing found").waitFor()
    await baba.getByLabel("Find").fill("")
    await baba.getByRole("treeitem", { name: "The rope" }).waitFor()
    await baba.getByRole("button", { name: "Show the inspector" }).click()
    await place.fill("Lake Garda")
    await baba.getByRole("button", { name: "Save" }).click()
    await baba.getByRole("button", { name: "Save" }).waitFor({ state: "detached" })
    assert.equal(await place.inputValue(), "Lake Garda")
    // A choice in the work brings its inspector at every width. The stage behind the work stays loaded.
    await baba.getByText("loaded 2").waitFor()
    // Keys that come while the place changes wait for it, and each counts from what the one before did.
    await baba.getByRole("button", { name: "Takes" }).evaluate((takes: HTMLElement) => {
      takes.click()
      for (const altKey of [true, true, false])
        dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, altKey, cancelable: true }))
    })
    await baba.locator("iframe").waitFor({ state: "hidden" })
    await baba.getByRole("tree", { name: "Scenes" }).waitFor({ state: "hidden" })
    assert.equal(await baba.getByRole("button", { name: "Hide the inspector" }).count(), 1)
    // The search lists what the page declares now, and runs it.
    await page.keyboard.press("Control+Shift+p")
    await baba.getByRole("combobox", { name: "Find an action" }).fill("side show")
    await baba.getByRole("option", { name: "Show the side" }).waitFor()
    assert.equal(await baba.getByRole("option").count(), 1)
    await page.keyboard.press("Enter")
    await baba.getByRole("tree", { name: "Scenes" }).waitFor()
    await baba.getByRole("button", { name: "Take one" }).click()
    await baba.getByRole("heading", { name: "About one" }).waitFor()
    assert.equal(await baba.getByRole("button", { name: "Take one" }).getAttribute("aria-current"), "true")
    await page.setViewportSize({ width: 400, height: 800 })
    await baba.getByRole("button", { name: "Take one" }).waitFor({ state: "hidden" })
    await baba.getByRole("button", { name: "Back to The rope" }).click()
    await page.waitForURL("**/studio-18/cut?scene=rope&view=takes")
    assert.equal(
      await baba.getByRole("button", { name: "Take one" }).evaluate((e) => e === document.activeElement),
      true
    )
    await baba.getByRole("button", { name: "Takes" }).click()
    await baba.frameLocator("iframe").getByText("Playing").waitFor()
    await baba.getByText("loaded 2").waitFor()
    // A layout in the wrong slot says which ones fit.
    await page.goto(origin + "/studio-18/cut?scene=rope&wrong=yes")
    await baba
      .getByRole("alert")
      .getByText("List does not fit into the dock of Studio. It takes Strip, Transport or Custom.")
      .waitFor()
    await page.setViewportSize({ width: 1280, height: 720 })
    // The controls stand in the header, or in a toolbar over the work. Both stay one line: controls without room wait
    // behind one button and keep what was typed in them. That button stands in the header, because a toolbar with
    // nothing else in it would take a row from the work.
    const typed = baba.getByRole("textbox", { name: "Frame", exact: true })
    const takes = baba.getByRole("button", { name: "Takes" })
    const wayBack = header.getByRole("button", { name: "Back to Harbor" })
    const workBar = work.locator("> [data-tools-overlay]")
    const more = header.getByRole("button", { name: "Controls" })
    const workTools = header.getByRole("button", { name: /^(Hide|Show) work tools/ })
    /**
     * Waits until the page of the Stage starts under the toolbar, or at the top while no toolbar is in sight. That one
     * may keep its box to be measured. The page fits itself to whole pixels.
     */
    const stageStarts = (floats: boolean) =>
      page.waitForFunction((floats) => {
        const main = document.querySelector("main")!
        const bar = main.querySelector(":scope > [data-tools-overlay]")
        const painted = [...(bar?.querySelectorAll("*") ?? [])].some(
          (e) =>
            e.checkVisibility({ visibilityProperty: true }) &&
            getComputedStyle(e).backgroundColor !== "rgba(0, 0, 0, 0)"
        )
        const { top, height } = main.querySelector("iframe")!.getBoundingClientRect()
        const start = floats ? bar!.getBoundingClientRect().bottom : main.getBoundingClientRect().top
        return painted === floats && height > 0 && top >= start && top < start + 12
      }, floats)
    /** What can be used in the bar of a part. */
    const inBar = (scope: ReturnType<typeof page.locator>) =>
      scope.locator("[data-tools-overlay] :is(button, input):visible").first()
    /** The save of a choice to fold a bar or to bring it back. */
    const savedBar = (name: string, folded: boolean) =>
      page.waitForResponse((r) => !!r.request().postData()?.includes(`"${name}":${folded}`))
    for (const [place, line] of [
      ["header", header],
      ["bar", workBar],
    ] as const) {
      await page.goto(origin + "/studio-18/cut?scene=rope&tools=" + place)
      await typed.fill("48")
      await line.getByRole("button", { name: "Takes" }).waitFor()
      assert.equal(await workBar.count(), place === "bar" ? 1 : 0)
      const heights = { header: (await bounds(header))[3], bar: (await bounds(line))[3] }
      // A round button has the same room on all sides, so a toolbar is as high as its controls with that room around them.
      if (place === "bar") {
        const button = (name: string) => edges(line.getByRole("button", { name }))
        const px = (length: number) => Number(length.toFixed(1))
        const [bar, first, second, last] = [
          await edges(line),
          await button("Mark the frame"),
          await button("Mute the frame"),
          await button("Takes"),
        ]
        assert.deepEqual(
          {
            height: px(bar.bottom - bar.top),
            round: [px(first.right - first.left), px(first.bottom - first.top)],
            start: px(first.left - bar.left),
            above: px(first.top - bar.top),
            below: px(bar.bottom - first.bottom),
            between: px(second.left - first.right),
            end: px(bar.right - last.right),
          },
          { height: 36, round: [28, 28], start: 4, above: 4, below: 4, between: 4, end: 4 }
        )
      }
      for (const [width, folded, narrow] of [
        [1280, false, false],
        [720, true, false],
        [400, true, true],
      ] as const) {
        await page.setViewportSize({ width, height: 800 })
        // The controls are folded at two of the widths, so the way back says which slots stand there.
        await wayBack.waitFor({ state: narrow ? "visible" : "detached" })
        await more.waitFor({ state: folded ? "visible" : "detached" })
        // Who was typing goes on at the button that took the field away.
        await (folded ? more : typed).and(baba.locator(":focus")).waitFor()
        await header.getByRole("heading", { name: "The rope" }).waitFor()
        const floats = place === "bar" && !folded
        await workTools.waitFor({ state: floats ? "visible" : "detached" })
        await stageStarts(floats)
        const { high, outside } = await (floats ? line : header).evaluate(async (line) => {
          for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
          const box = line.getBoundingClientRect()
          const toggle = document.querySelector("[aria-label$=' the inspector'][aria-pressed]")!.getBoundingClientRect()
          const outside = [...line.querySelectorAll("button, input, h1")]
            .filter((control) => control.checkVisibility({ visibilityProperty: true }))
            .map((control) => ({ name: control.ariaLabel || control.textContent, at: control.getBoundingClientRect() }))
            .filter(
              ({ at }) =>
                at.top < box.top ||
                at.bottom > box.bottom ||
                at.left < box.left ||
                at.right > box.right + 1 ||
                (at.right > toggle.left + 1 &&
                  at.left < toggle.right &&
                  at.bottom > toggle.top &&
                  at.top < toggle.bottom)
            )
          return { high: box.height, outside: outside.map(({ name, at }) => [name, at.left, at.right, box.right]) }
        })
        assert.deepEqual(
          { high, outside },
          { high: heights[floats ? "bar" : "header"], outside: [] },
          place + " at " + width
        )
      }
      await takes.waitFor({ state: "hidden" })
      await more.press("Enter")
      const controls = baba.getByRole("dialog", { name: "Controls" })
      await controls.getByRole("button", { name: "Takes" }).waitFor()
      assert.equal(await baba.getByRole("button", { name: "Takes", includeHidden: true }).count(), 1)
      assert.equal(await controls.getByRole("textbox", { name: "Frame", exact: true }).inputValue(), "48")
      await controls.getByRole("button", { name: "Last shot" }).press("Enter")
      await page.waitForURL((url) => url.searchParams.get("shot") === "noon")
      await page.keyboard.press("Escape")
      await controls.waitFor({ state: "detached" })
      await more.and(baba.locator(":focus")).waitFor()
      await page.setViewportSize({ width: 1280, height: 720 })
      await line.getByRole("button", { name: "Takes" }).waitFor()
      assert.equal(await more.count(), 0)
      assert.equal(await typed.inputValue(), "48")
    }
    // A Stage does not scroll, so it makes room for its toolbar. It gets the room back without loading again, and what
    // stands beside and below it stays.
    {
      const frame = work.locator("iframe")
      await baba.frameLocator("iframe").getByText("Playing").waitFor()
      await baba.getByText("loaded 1").waitFor()
      // Earlier steps hid it and brought it back faster than that is saved.
      await inspector.waitFor()
      const loaded = (await frame.elementHandle())!
      const around = () => Promise.all([edges(header), edges(inspector), edges(dock)])
      const before = await around()
      const line = (await edges(workBar)).bottom
      /** Waits until the page has fitted itself to its place. A page that was put there anew would have no size here. */
      const fits = (below: boolean) =>
        page.waitForFunction(
          ({ loaded, line, end, below }) => {
            const { top, bottom, height } = loaded.getBoundingClientRect()
            return height > 0 && bottom <= end && top >= line === below
          },
          { loaded, line, end: before[2]!.top, below }
        )
      await fits(true)
      await header.getByRole("button", { name: "Hide work tools", expanded: true }).click()
      await inBar(work).waitFor({ state: "hidden" })
      await fits(false)
      assert.deepEqual(await around(), before)
      await header.getByRole("button", { name: "Show work tools", expanded: false }).press("Enter")
      await workBar.waitFor()
      await fits(true)
      assert.deepEqual(await around(), before)
      assert.equal(await typed.inputValue(), "48")
      await baba.getByText("loaded 1").waitFor()
    }
    // A toolbar that is folded away in a wide place stays so there. In a narrow place the button for the controls stands
    // in the title all the same, with no arrow before it, and using it changes nothing about that choice.
    {
      const show = header.getByRole("button", { name: "Show work tools", expanded: false })
      const focused = baba.locator(":focus")
      const direct = async () => {
        await more.waitFor()
        await workTools.waitFor({ state: "detached" })
        await stageStarts(false)
      }
      const away = async () => {
        await show.waitFor()
        await more.waitFor({ state: "detached" })
        await stageStarts(false)
      }
      const kept = savedBar("work", true)
      await header.getByRole("button", { name: "Hide work tools", expanded: true }).click()
      await away()
      await kept
      for (const width of [720, 400]) {
        await page.setViewportSize({ width, height: 800 })
        await wayBack.waitFor({ state: width === 400 ? "visible" : "detached" })
        await direct()
        // The button takes the place of the arrow, also for the keyboard.
        await more.and(focused).waitFor()
      }
      await more.press("Enter")
      const controls = baba.getByRole("dialog", { name: "Controls" })
      const frame = controls.getByRole("textbox", { name: "Frame", exact: true })
      assert.equal(await frame.inputValue(), "48")
      await frame.fill("96")
      await page.keyboard.press("Escape")
      await controls.waitFor({ state: "detached" })
      await more.and(focused).waitFor()
      await direct()
      await page.setViewportSize({ width: 1280, height: 720 })
      await away()
      await show.and(focused).waitFor()
      await baba.getByText("loaded 1").waitFor()
      // The same after a start in the narrow place.
      await page.setViewportSize({ width: 400, height: 800 })
      await direct()
      await page.reload()
      await direct()
      await page.setViewportSize({ width: 1280, height: 720 })
      await away()
      const back = savedBar("work", false)
      await show.press("Enter")
      await header.getByRole("button", { name: "Hide work tools", expanded: true }).and(focused).waitFor()
      await workBar.getByRole("button", { name: "Takes" }).waitFor()
      await stageStarts(true)
      await back
    }
    // Side, work and inspector each have tools that float over their own content.
    await page.goto(origin + "/studio-18/reel")
    const scenes = side.getByRole("tree", { name: "Scenes" })
    const selected = side.getByRole("button", { name: "Selected item actions" })
    const findScene = side.getByRole("searchbox", { name: "Find a scene" })
    const findLine = work.getByRole("searchbox", { name: "Find a line" })
    await scenes.getByRole("treeitem", { name: "Scene 3", exact: true }).waitFor()
    // The menu of the selected item stands there too, as long as the tree holds that item.
    assert.equal(await selected.count(), 0)
    await scenes.getByRole("treeitem", { name: "Scene 3", exact: true }).click()
    await selected.press("Enter")
    await baba.getByRole("menuitem", { name: "Note s3" }).click()
    await page.waitForURL((url) => url.searchParams.get("note") === "s3")
    await scenes.getByRole("treeitem", { name: "Scene 4", exact: true }).click()
    await page.waitForURL((url) => url.searchParams.get("scene") === "s4")
    await selected.click()
    await baba.getByRole("menuitem", { name: "Note s4" }).waitFor()
    await page.keyboard.press("Escape")
    await baba.getByRole("menu").waitFor({ state: "detached" })
    await findScene.fill("Scene 12")
    await selected.waitFor({ state: "detached" })
    await findScene.fill("")
    await selected.waitFor()
    /** The tools stand in one line inside their part, and its content starts below them. */
    const floating = async (scope: ReturnType<typeof page.locator>, name: string) => {
      const { bar, body, pane, first, controls, onTop, bordered } = await tools(scope, 0)
      assert(bar.left > body.left && bar.right < body.right && bar.top >= body.top - 1, name + " is inset")
      assert(pane.top <= bar.top && pane.bottom > bar.bottom && first >= bar.bottom, name + " leaves room")
      assert(
        controls.length && controls.every((c) => c.top >= bar.top && c.bottom <= bar.bottom + 1),
        name + " is one line"
      )
      assert(
        controls.every((c) => c.left >= bar.left && c.right <= bar.right + 1) && onTop,
        name + " shows its controls"
      )
      assert(!bordered, name + " has no border")
      return bar
    }
    for (const [scope, name] of [
      [side, "side"],
      [work, "work"],
      [inspector, "inspector"],
    ] as const) {
      // The pointer and the focus stay away, because both change the look of what they are on.
      await page.mouse.move(0, 0)
      await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
      const bar = await floating(scope, name)
      const clip = {
        x: bar.left + 24,
        y: bar.top + 4,
        width: bar.right - bar.left - 48,
        height: bar.bottom - bar.top - 8,
      }
      // The content passes under the tools, and nothing of it shines through.
      const passed = await tools(scope, 400)
      assert(passed.under > 0 && passed.onTop, name)
      assert.deepEqual(passed.bar, bar)
      // Only the color under the tools changes between two pictures. Where text is smoothed by subpixel, a scroll alone
      // would draw the text of the tools in another way.
      const paint = (color: string, opacity: string) =>
        scope.locator("[data-tools-overlay]").evaluate(
          (bar, [color, opacity]) => {
            bar.style.opacity = opacity
            bar.parentElement!.style.background = color
          },
          [color, opacity] as const
        )
      const through = async (opacity: string) => {
        await paint("rgb(255 0 0)", opacity)
        const red = await page.screenshot({ clip })
        await paint("rgb(0 255 255)", opacity)
        const far = await apart(red, await page.screenshot({ clip }))
        await paint("", "")
        return far
      }
      const far = await through("")
      assert(far <= 8, name + " is opaque, and differs by " + far)
      // The same pictures tell when a twentieth of that color shines through.
      const faint = await through("0.95")
      assert(faint > 8, name + " at 0.95 lets its content through, and differs by " + faint)
    }
    // The keys bring a row out from under the tools.
    await scenes.focus()
    await page.keyboard.press("End")
    await page.keyboard.press("PageUp")
    await page.waitForFunction(() => {
      const tree = document.activeElement!
      const row = document.getElementById(tree.getAttribute("aria-activedescendant")!)
      const bar = tree.closest("[data-tools-body]")!.querySelector("[data-tools-overlay]")!
      return row && row.getBoundingClientRect().top >= bar.getBoundingClientRect().bottom
    })
    for (const scope of [work, inspector]) {
      await tools(scope, 400)
      const covered = await scope.evaluate((scope) => {
        const end = scope.querySelector("[data-tools-overlay]")!.getBoundingClientRect().bottom
        const rows = [...scope.querySelectorAll<HTMLElement>("[data-tools-pane] [data-object]")]
        const clear = rows.findIndex((row) => row.getBoundingClientRect().top >= end)
        rows[clear]!.focus({ preventScroll: true })
        return rows[clear - 1]!.dataset.object!
      })
      await page.keyboard.press("ArrowUp")
      const row = scope.locator(`[data-object=${covered}]`)
      await row.and(baba.locator(":focus")).waitFor()
      assert((await edges(row)).top >= (await tools(scope)).bar.bottom, covered)
    }
    // The fade starts where the tools end, once something has gone under them.
    for (const [scope, name] of [
      [side, "side"],
      [work, "work"],
      [inspector, "inspector"],
    ] as const) {
      const pane = scope.locator("[data-tools-pane]")
      const { bar, pane: box } = await tools(scope, 0)
      const start = Math.ceil(bar.bottom - box.top) + 2
      const [resting] = await contrast(pane, { place: 0, start })
      const [passing] = await contrast(pane, { place: 0.5, start })
      assert(resting! < 32 && passing! > 64, name + " fades from " + resting + " to " + passing)
    }
    await page.reload()
    // A name without room goes by while the pointer stays on its row, again and again. It is back as soon as the pointer
    // leaves. A name with room stands still, and so do all of them for who wants less motion.
    for (const [scope, long, short, turns] of [
      [side, "s2", "s3", 3],
      [inspector, "r2", "r3", 1],
    ] as const) {
      const row = scope.locator(`[data-object=${long}]`)
      const whole = scope.locator(`[data-object=${short}]`)
      await page.mouse.move(0, 0)
      const rest = await nameAt(row)
      await row.hover()
      const { began } = await follow(row, rest, { turns })
      await page.mouse.move(0, 0)
      assert(Math.abs((await nameAt(row)) - rest) < 1, long + " is back")
      const wholeRest = await nameAt(whole)
      await whole.hover()
      assert((await follow(whole, wholeRest, { time: began * 1.5 })).far < 1, short + " stands still")
      await page.emulateMedia({ reducedMotion: "reduce" })
      await row.hover()
      assert((await follow(row, rest, { time: began * 1.5 })).far < 1, long + " stands still with less motion")
      await page.emulateMedia({ reducedMotion: null })
      await page.mouse.move(0, 0)
    }
    // Each part folds its tools on its own and keeps them so. A search goes on, in sight and with a way to end it.
    const tell = (action: "Hide" | "Show", name: string) =>
      studio.getByRole("button", { name: `${action} ${name} tools`, exact: true })
    for (const [scope, name, search, query, other] of [
      [side, "side", findScene, "Scene 12", "s2"],
      [work, "work", findLine, "Line 12", "l2"],
    ] as const) {
      await search.fill(query)
      await scope.locator(`[data-object=${other}]`).waitFor({ state: "detached" })
      const lower = (await tools(scope, 0)).first
      const kept = savedBar(name, true)
      await tell("Hide", name).click()
      await inBar(scope).waitFor({ state: "hidden" })
      await kept
      assert((await tools(scope, 0)).first < lower)
      await studio
        .getByRole("button", { name: new RegExp(`^Show ${name} tools.*${query}`) })
        .getByText(query)
        .waitFor()
    }
    await tell("Hide", "inspector").waitFor()
    await page.reload()
    for (const [scope, title, name, query, other] of [
      [side, side, "side", "Scene 12", "s2"],
      [work, header, "work", "Line 12", "l2"],
    ] as const) {
      await studio.getByRole("button", { name: new RegExp(`^Show ${name} tools.*${query}`) }).waitFor()
      await inBar(scope).waitFor({ state: "hidden" })
      assert.equal(await scope.locator("[data-object]").count(), 1)
      await title.getByRole("button", { name: "Clear the search" }).press("Enter")
      await scope.locator(`[data-object=${other}]`).waitFor()
      // The tools stay folded, and the same button brings them back.
      await tell("Show", name).and(baba.locator(":focus")).waitFor()
      const kept = savedBar(name, false)
      await page.keyboard.press("Enter")
      await inBar(scope).waitFor()
      await kept
    }
    await inspector.locator("[data-tools-overlay]").waitFor()
    // Two quick choices are saved one after the other, so the last one stays, however long the first one takes.
    for (const [what, name, shown] of [
      ["work tools", "voss.bars", '"work":false'],
      ["the inspector", "voss.inspector", '"hidden":false'],
    ] as const) {
      const first = Promise.withResolvers<void>()
      const steps: string[] = []
      await page.route("**/_/page/run", async (route) => {
        const asked = route.request().postDataJSON()
        if (asked.op !== "storage.set" || asked.name !== name) return route.continue()
        if (steps.push("sent") === 1) await first.promise
        await route.continue()
      })
      const sent = page.waitForRequest((r) => !!r.postData()?.includes(name))
      const kept = page.waitForResponse((r) => [name, shown].every((part) => r.request().postData()?.includes(part)))
      await studio.getByRole("button", { name: "Hide " + what, exact: true }).click()
      await sent
      await studio.getByRole("button", { name: "Show " + what, exact: true }).click()
      await studio.getByRole("button", { name: "Hide " + what, exact: true }).waitFor()
      // A second request that does not wait for the first one has left by now.
      await page.evaluate(() => new Promise(requestAnimationFrame))
      steps.push("released")
      first.resolve()
      await kept
      assert.deepEqual(steps, ["sent", "released", "sent"], name)
      await page.unroute("**/_/page/run")
      await page.reload()
      await studio.getByRole("button", { name: "Hide " + what, exact: true }).waitFor()
    }
    // At every width the part that is seen has its tools inside it.
    await page.setViewportSize({ width: 720, height: 800 })
    await inspector.waitFor({ state: "hidden" })
    await floating(side, "side at 720")
    await floating(work, "work at 720")
    // Beside a search the button for the controls stays in the toolbar.
    await workBar.getByRole("button", { name: "Controls" }).waitFor()
    await workTools.waitFor()
    assert.equal(await more.count(), 0)
    // So does the arrow, which folds the whole toolbar away here too.
    await tell("Hide", "work").click()
    await inBar(work).waitFor({ state: "hidden" })
    await tell("Show", "work").waitFor()
    assert.equal(await more.count(), 0)
    await tell("Show", "work").press("Enter")
    await inBar(work).waitFor()
    await page.setViewportSize({ width: 400, height: 800 })
    await side.waitFor({ state: "hidden" })
    await floating(work, "work at 400")
    await baba.getByRole("button", { name: "Show the inspector" }).click()
    await work.waitFor({ state: "hidden" })
    await floating(inspector, "inspector at 400")
    await baba.getByRole("button", { name: "Hide the inspector" }).click()
    await baba.getByRole("button", { name: "Back to Reel" }).click()
    await scenes.waitFor()
    await floating(side, "side at 400")
    await page.setViewportSize({ width: 1280, height: 720 })
    errors.length = 0
    // Every example of the design system runs.
    await page.goto(origin + "/" + basename(process.cwd()) + "/design-system")
    await baba.locator("[data-object=button]").waitFor()
    const parts = await baba.locator("[data-object]").evaluateAll((rows) => rows.map((row) => row.dataset.object!))
    for (const part of parts) {
      await baba.evaluate((_, part) => window.voss.frame.update({ part }, { replace: true }), part)
      await baba.getByRole("heading", { name: "Code", exact: true }).last().waitFor()
      const alerts = await baba.getByRole("alert").allInnerTexts()
      assert.deepEqual(alerts, part === "safe" ? ["This part failed: No waveform"] : [], part)
    }
    // Words are found in a file, tabs close, and keys answer from anywhere in the view.
    const part = async (id: string) => {
      await page.goto(origin + "/" + basename(process.cwd()) + "/design-system?part=" + id)
      await baba.getByRole("heading", { name: "Code", exact: true }).waitFor()
    }
    await part("source")
    await baba.getByRole("region", { name: "cut.ts" }).click()
    await page.keyboard.press("Control+f")
    await page.keyboard.type("film")
    await baba.getByRole("status").getByText("1 of 7").waitFor()
    await page.keyboard.press("Shift+Enter")
    await baba.getByRole("status").getByText("7 of 7").waitFor()
    await page.keyboard.press("Escape")
    await baba.locator("mark").first().waitFor({ state: "detached" })
    await baba.getByRole("button", { name: "Note on line 4" }).click()
    await baba.getByRole("dialog").getByText("Mira decided this").waitFor()
    await part("file-tabs")
    await baba.getByRole("tab", { name: "cut.ts" }).click({ button: "right" })
    await baba.getByRole("menuitem", { name: "Close others" }).click()
    await baba.getByRole("tab", { name: "notes.md" }).waitFor({ state: "detached" })
    assert.equal(await baba.getByRole("tab").count(), 1)
    await part("use-keys")
    await page.keyboard.press("j")
    await baba.getByText("Second take", { exact: true }).waitFor()
    await part("diff")
    await page.keyboard.press("n")
    await baba.locator("[data-change][data-now]").waitFor()
    await part("markdown")
    await baba.getByRole("button", { name: "notes on light" }).click()
    await baba.getByText("Opened light.md").waitFor()
    // The empty string is a value like any other.
    await part("segmented")
    await baba.getByRole("radio", { name: "Kept" }).click()
    await baba.getByRole("radio", { name: "Kept", checked: true }).waitFor()
    await baba.getByRole("radio", { name: "All" }).click()
    await baba.getByRole("radio", { name: "All", checked: true }).waitFor()
    await part("select")
    const track = baba.getByRole("combobox", { name: "Track" })
    const format = baba.getByRole("combobox", { name: "Format" })
    const options = baba.getByRole("option")
    const find = baba.locator("input:focus")
    const closes = async (select: typeof track, chosen: string) => {
      await options.first().waitFor({ state: "detached" })
      await select.and(baba.locator(":focus")).waitFor()
      await select.getByText(chosen, { exact: true }).waitFor()
    }
    /** How it looks by itself, without the pointer on it. */
    const look = async (select: typeof track) => {
      await page.mouse.move(0, 0)
      return select.evaluate(async (select) => {
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
        for (const a of select.getAnimations()) if (a.timeline instanceof DocumentTimeline) a.finish()
        const { backgroundColor, borderTopColor, boxShadow } = getComputedStyle(select)
        return [backgroundColor, borderTopColor, boxShadow]
      })
    }
    const resting = await look(track)
    await track.click()
    await find.waitFor()
    assert.equal(await track.getAttribute("aria-expanded"), "true")
    assert.notDeepEqual(await look(track), resting)
    await options.filter({ hasText: "None" }).click()
    await closes(track, "None")
    await page.mouse.move(0, 0)
    // Words narrow it, in any case. Escape leaves the choice as it was, and the next time all of it is there again.
    await track.press("Enter")
    await find.fill("mus")
    await options.filter({ hasText: "Voice" }).waitFor({ state: "detached" })
    assert.deepEqual(await options.allInnerTexts(), ["Music"])
    await page.keyboard.press("Escape")
    await closes(track, "None")
    await track.press("Enter")
    await options.filter({ hasText: "Voice" }).waitFor()
    assert.equal(await options.count(), 3)
    await find.fill("mus")
    await options.filter({ hasText: "Voice" }).waitFor({ state: "detached" })
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Enter")
    await closes(track, "Music")
    // A letter typed on the button is the first one of the search.
    await page.keyboard.press("v")
    await find.waitFor()
    assert.equal(await find.inputValue(), "v")
    await page.keyboard.press("Escape")
    await closes(track, "Music")
    // What is not there can be made where the baba allows it, without the spaces around it. Enter goes to the offer first
    // and takes it with the second press.
    await track.press("Enter")
    await find.fill("   ")
    await options.filter({ hasText: "Voice" }).waitFor()
    assert.equal(await options.count(), 3)
    await find.fill(" voice ")
    await options.filter({ hasText: "Music" }).waitFor({ state: "detached" })
    assert.deepEqual(await options.allInnerTexts(), ["Voice"])
    await find.fill("  Foley  ")
    const create = options.filter({ hasText: "Foley" })
    await create.waitFor()
    assert.equal(await options.count(), 1)
    await page.keyboard.press("Enter")
    assert(await create.isVisible())
    await track.getByText("Music", { exact: true }).waitFor()
    await page.keyboard.press("Enter")
    await closes(track, "Foley")
    await track.press("Enter")
    await baba.getByRole("option", { name: "Foley", exact: true }).waitFor()
    assert.equal(await options.count(), 4)
    await page.keyboard.press("Escape")
    await closes(track, "Foley")
    await format.press("Enter")
    await find.fill("Foley")
    await baba.getByRole("status").getByText("Nothing found").waitFor()
    assert.equal(await options.count(), 0)
    await page.keyboard.press("Enter")
    await format.getByText("ProRes 422", { exact: true }).waitFor()
    await page.keyboard.press("Escape")
    await closes(format, "ProRes 422")
    // Settings stand in two columns with a line between their sections, in a wide window and in the narrowest one.
    await part("settings")
    const playback = baba.getByRole("button", { name: "Playback" })
    const settings = baba.getByRole("dialog", { name: "Playback" })
    const buildAgain = settings.getByRole("button", { name: "Build again" })
    for (const [width, height] of [
      [1280, 900],
      [320, 900],
      [320, 300],
    ] as const) {
      await page.setViewportSize({ width, height })
      await playback.click()
      await settings.waitFor()
      const { inside, scrolls, across, names, choices, values, sections } = await settings.evaluate(async (panel) => {
        await document.fonts.ready
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
        const body = panel.querySelector("[data-slot=settings]")!
        const box = panel.getBoundingClientRect()
        // Both edges of what the settings can use. A scrollbar takes its room from the end.
        const from = body.getBoundingClientRect().left + body.clientLeft
        const to = from + body.clientWidth
        const words = (node: Node) => {
          const range = document.createRange()
          range.selectNodeContents(node)
          return { rect: range.getBoundingClientRect(), lines: range.getClientRects().length }
        }
        const all = (selector: string) => [...panel.querySelectorAll(selector)]
        const round = (length: number) => Math.round(length)
        return {
          inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
          scrolls: body.scrollHeight > body.clientHeight,
          across: body.scrollWidth > body.clientWidth,
          names: all("h2, dt, [data-slot=field-name]").map((e) => round(words(e).rect.left - from)),
          choices: all("[data-slot=segmented], [data-slot=select-trigger]").map((e) => {
            const { left, right } = e.getBoundingClientRect()
            return { start: round(left - from), end: round(to - right) }
          }),
          values: all("dd").map((e) => {
            const value = words(document.createTreeWalker(e, NodeFilter.SHOW_TEXT).nextNode()!)
            const buttons = [...e.querySelectorAll("button")].map((button) => button.getBoundingClientRect())
            return {
              start: round(value.rect.left - from),
              lines: value.lines,
              end: buttons.length ? round(to - buttons.at(-1)!.right) : undefined,
              covered: buttons.some((b) => b.left < value.rect.right && b.top < value.rect.bottom),
              outlined: [...e.querySelectorAll("button")].every(
                (button) => getComputedStyle(button).borderTopColor !== "rgba(0, 0, 0, 0)"
              ),
            }
          }),
          sections: all("section").map((e) => ({
            whole: e.getBoundingClientRect().width === body.clientWidth,
            line: parseFloat(getComputedStyle(e).borderTopWidth) > 0,
          })),
        }
      })
      const at = `settings at ${width} × ${height}`
      assert(inside && !across, at + " stay in the window")
      assert.equal(scrolls, height === 300, at)
      assert.equal(new Set(names).size, 1, at + ": " + names)
      const { start, end } = choices[0]!
      assert(
        choices.every((c) => meet(c.start, start) && meet(c.end, end)) && meet(names[0]!, end),
        at + ": " + JSON.stringify({ names, choices })
      )
      assert(
        values.every((v) => Math.abs(v.start - start) <= 1 && v.lines === 1 && !v.covered && v.outlined) &&
          values.filter((v) => v.end !== undefined).length === 2 &&
          values.every((v) => v.end === undefined || meet(v.end, end)),
        at + ": " + JSON.stringify(values)
      )
      assert.deepEqual(
        sections.map((s) => s.line),
        [false, true, true],
        at
      )
      assert(scrolls || sections.every((s) => s.whole), at + " have lines across all of it")
      // The keyboard brings into view what is further down.
      await buildAgain.focus()
      assert((await edges(buildAgain)).bottom <= height, at)
      await page.keyboard.press("Escape")
      await settings.waitFor({ state: "detached" })
      await playback.and(baba.locator(":focus")).waitFor()
    }
    await page.setViewportSize({ width: 1280, height: 720 })
    // A choice that opens over the settings closes alone.
    await playback.press("Enter")
    await settings.getByRole("combobox", { name: "Language" }).click()
    await find.waitFor()
    await page.keyboard.press("Escape")
    await options.first().waitFor({ state: "detached" })
    await settings.getByRole("button", { name: "Stop" }).click()
    await settings.getByRole("button", { name: "Start", exact: true }).waitFor()
    await page.keyboard.press("Escape")
    await settings.waitFor({ state: "detached" })
    // What scrolls fades only where there is more, and not once all of it fits.
    await part("scroll")
    const takesPanes = baba.locator(".pane", { has: page.getByText("Take 1", { exact: true }) })
    for (const [pane, across] of [
      [takesPanes.nth(1), false],
      [takesPanes.nth(2), true],
    ] as const) {
      // Its scrollbar is there while it scrolls and while the pointer is on it, and not while the pointer is elsewhere
      // in the part. It has no arrows.
      const seen = async (shown: boolean, meanwhile = async () => {}) => {
        const end = performance.now() + 15000
        for (;;) {
          await meanwhile()
          const bar = await scrollbar(pane, across)
          if (bar.shown === shown) return bar
          assert(performance.now() < end, `The scrollbar ${shown ? "does not show" : "stays"}, across: ${across}`)
        }
      }
      const { left, top, right, bottom } = await edges(pane)
      const middle = [(left + right) / 2, (top + bottom) / 2] as const
      await page.mouse.move(...middle)
      await seen(false)
      let step = 12
      let scrolled = 0
      await seen(true, async () => {
        scrolled = performance.now()
        step = -step
        await page.mouse.wheel(across ? step : 0, across ? 0 : step)
      })
      await seen(false)
      const idle = performance.now() - scrolled
      await pane.evaluate((pane, across) => {
        if (across) pane.scrollLeft = (pane.scrollWidth - pane.clientWidth) / 2
        else pane.scrollTop = (pane.scrollHeight - pane.clientHeight) / 2
      }, across)
      await seen(false)
      await page.mouse.move(across ? middle[0] : right - 4, across ? bottom - 4 : middle[1])
      assert(!(await seen(true)).ends, "The scrollbar has arrows, across: " + across)
      // It stays longer than it does after scrolling.
      for (const end = performance.now() + idle * 1.5; performance.now() < end;)
        assert((await scrollbar(pane, across)).shown, "The scrollbar leaves the pointer, across: " + across)
      await page.mouse.move(...middle)
      await seen(false)
      assert.deepEqual(await fades(pane, across, 0), [false, true])
      assert.deepEqual(await fades(pane, across, 0.5), [true, true])
      assert.deepEqual(await fades(pane, across, 1), [true, false])
    }
    await takesPanes.nth(1).evaluate((pane) => void (pane.parentElement!.style.height = "480px"))
    assert.deepEqual(await fades(takesPanes.nth(1), false, 0), [false, false])
    // A tree is as open as it was left, also after a reload.
    await part("tree")
    // Anything that opens has one icon, be it a pair or a caret.
    const script = baba.getByRole("tree", { name: "Script" })
    for (const name of ["First act", "Second act"]) {
      const act = script.getByRole("treeitem", { name })
      assert.equal((await glyphs(act)).length, 1)
      await act.click()
      await act.and(baba.locator("[aria-expanded=true]")).waitFor()
      assert.equal((await glyphs(act)).length, 1)
    }
    const lake = baba.getByRole("treeitem", { name: "lake" })
    await lake.click()
    await baba.getByRole("treeitem", { name: "night.md" }).waitFor()
    await page.reload()
    await baba.getByRole("treeitem", { name: "night.md" }).waitFor()
    await lake.click()
    await baba.getByRole("treeitem", { name: "night.md" }).waitFor({ state: "detached" })
    // A Split keeps the way beside the work, and shows one of them in a narrow place.
    const parted = baba.locator("[data-page-layout=Split]").first()
    await parted.locator("> aside").waitFor()
    await parted.locator("main").first().waitFor()
    await page.setViewportSize({ width: 400, height: 800 })
    await parted.locator("> aside").waitFor({ state: "hidden" })
    await baba.getByRole("button", { name: "Back to Design system" }).click()
    await parted.locator("> aside").waitFor()
    await parted.locator("main").first().waitFor({ state: "hidden" })
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(origin + "/personal/column")
    // A baba is its source. A reload shows an edit, and a mistake shows where it is.
    const source = join(data, "skills/fixture/babas/column/main.tsx")
    const code = await readFile(source, "utf8")
    await writeFile(source, code.replace('title: "Harbor"', 'title: "Lighthouse"'))
    await page.reload()
    await baba.getByRole("button", { name: /Lighthouse/ }).waitFor()
    await writeFile(source, code.replace("const projects = [", "const projects = <"))
    await page.reload()
    await baba
      .getByRole("alert")
      .getByText(/main\.tsx:\d+:\d+/)
      .waitFor()
    await writeFile(source, code.replaceAll("Section", "Sectionn"))
    await page.reload()
    await baba.getByRole("alert").getByText("Sectionn").waitFor()
    errors.length = 0
    await writeFile(source, code)
    await page.goto(origin + "/personal/column?project=atlas&document=credits")
    await baba.getByRole("heading", { level: 1, name: "Credits" }).waitFor()
    await baba.getByRole("button", { name: "Back to Atlas" }).click()
    await page.waitForURL("**/personal/column?project=atlas")
    await baba.getByRole("button", { name: /Outline/ }).waitFor()
    await page.goto(origin + "/personal/reader?walk=ridge&section=pack")
    await baba.locator("article [aria-current]").getByText("Packing list").waitFor()
    await baba.getByRole("treeitem", { name: "Lake circuit" }).click()
    await page.waitForURL("**/personal/reader?walk=lake")
    await page.goBack()
    await baba.locator("article [aria-current]").getByText("Packing list").waitFor()
    await page.goto(origin)
    const finder = baba.getByRole("combobox", { name: "Find a view" })
    await finder.waitFor()
    const apps = baba.getByRole("region", { name: "Babas", exact: true })
    const openBaba = async (name: string) => apps.getByRole("button", { name: "Views of " + name, exact: true }).click()
    const openView = async (name: string) => baba.getByRole("link", { name, exact: true }).click()
    assert.equal(await page.locator(".rail, #guide, #about").count(), 0)
    const home = baba.getByRole("heading", { name: "All babas", exact: true })
    await home.waitFor()
    assert.equal(await page.locator("#switch [data-slot=voss-mark]").count(), 1)
    const projects = baba.getByRole("navigation", { name: "Project navigation" })
    const choose = (name: string) => projects.getByRole("link", { name, exact: true }).click()
    const findProject = finder
    const resize = baba.getByRole("separator", { name: "Width of the side" })
    const initialWidth = (await bounds(projects))[2]!
    await resize.press("ArrowRight")
    assert.equal((await bounds(projects))[2], initialWidth + 16)
    const kept = page.waitForResponse((r) => !!r.request().postData()?.includes('"hidden":true'))
    await baba.getByRole("button", { name: "Hide the side" }).click()
    await projects.waitFor({ state: "hidden" })
    await kept
    await page.reload()
    await home.waitFor()
    // Nothing is chosen, so nothing leads back.
    assert.equal(await baba.getByRole("button", { name: /^Back to/ }).count(), 0)
    await baba.getByRole("button", { name: "Show the side" }).click()
    assert.equal((await bounds(projects))[2], initialWidth + 16)
    const folder = join(data, "Brand Studio")
    const brief = join(folder, "skills", "editorial", "babas", "brief")
    await mkdir(brief, { recursive: true })
    await writeFile(join(brief, "index.html"), '<script src="/_/sdk.js"></script><body>Studio brief</body>')
    const addProject = projects.getByRole("button", { name: "Add project" })
    const registration = baba.getByRole("dialog", { name: "Add project" })
    /** Walks from where the list begins to a folder that holds babas. */
    async function chooseFolder(wanted: string) {
      wanted = await realpath(wanted)
      const place = registration.locator("[data-folder^='/']")
      for (;;) {
        const at = (await place.getAttribute("data-folder"))!
        if (at === wanted) break
        const inside = wanted.startsWith(at === "/" ? at : at + "/")
        const next = inside ? wanted.slice(at === "/" ? 1 : at.length + 1).split("/")[0]! : ""
        if (inside) await registration.locator(`[data-object="${next}"]`).click()
        else await registration.getByRole("button", { name: "Folder above" }).click()
        await registration.locator(`[data-folder="${inside ? join(at, next) : dirname(at)}"]`).waitFor()
      }
      await registration.getByRole("button", { name: "Choose this folder" }).click()
      await registration.getByRole("button", { name: "Change" }).waitFor()
    }
    const projectName = registration.getByLabel("Project name")
    const confirmProject = registration.getByRole("button", { name: "Add project" })
    await finder.fill("review/copy")
    await finder.press("Enter")
    await page.waitForURL("**/studio-1@proofs")
    const worktreePath = await realpath(linkedFolder)
    await baba.locator("header").getByRole("button", { name: worktreePath, exact: true }).click()
    await baba.getByRole("dialog", { name: "Directory path" }).getByText(worktreePath, { exact: true }).waitFor()
    await page.keyboard.press("Escape")
    const across = baba.getByRole("region", { name: "Across studio-1" })
    assert.equal(await across.getByRole("link", { name: "Notes" }).getAttribute("href"), "/studio-1/notes")
    // The real answer comes from GitHub, which refuses after some runs.
    await page.route("**/_/api/run", (route) =>
      route.request().postDataJSON().name === "updates" ? route.fulfill({ json: "" }) : route.continue()
    )
    await projects.getByRole("link", { name: "Settings", exact: true }).click()
    await page.waitForURL("**/settings?project=studio-1%40proofs")
    await page.setViewportSize({ width: 390, height: 720 })
    await baba.getByRole("button", { name: "Back to studio-1 / proofs" }).click()
    await page.waitForURL("**/studio-1@proofs")
    await page.setViewportSize({ width: 1280, height: 720 })
    await choose("All babas")
    await addProject.click()
    // The search and the list keep their heights in a column, so the whole dialog stays in sight.
    const search = registration.locator("label", { has: page.locator("#find-folder") })
    await registration.locator("[data-folder^='/']").waitFor()
    assert.equal((await search.boundingBox())!.height, 32)
    assert(await registration.evaluate((e) => e.scrollHeight <= e.clientHeight))
    await chooseFolder(linkedFolder)
    await registration.getByRole("button", { name: "Open project" }).click()
    await page.waitForURL("**/studio-1@proofs")
    await across.waitFor()
    await finder.fill("Promptware")
    await baba.getByRole("heading", { name: "Search results" }).waitFor()
    await apps.getByRole("link", { name: "Promptware", exact: true }).first().waitFor()
    await finder.press("Escape")
    await across.waitFor()
    await choose("All babas")
    await addProject.click()
    await chooseFolder(folder)
    assert.equal(await projectName.inputValue(), "brand-studio")
    await registration.getByText("1 baba").waitFor()
    await registration.getByRole("button", { name: "Cancel" }).click()
    assert(!(await readdir(join(data, "projects"))).includes("brand-studio"))
    await page.setViewportSize({ width: 390, height: 720 })
    await baba.getByRole("button", { name: "Choose project · All babas" }).click()
    await addProject.click()
    await chooseFolder(folder)
    await projectName.fill("personal")
    assert(await confirmProject.isDisabled())
    await projectName.fill("studio-1")
    assert(await confirmProject.isDisabled())
    await projectName.fill("editorial")
    await noOverflow()
    if (https) await projectName.press("Enter")
    else await confirmProject.click()
    await page.waitForURL("**/editorial")
    await apps.getByRole("link", { name: "brief" }).click()
    await baba.getByText("Studio brief", { exact: true }).waitFor()
    await page.goBack()
    await page.waitForURL("**/editorial")
    await page.setViewportSize({ width: 1280, height: 720 })
    await addProject.click()
    await chooseFolder(folder)
    await registration.getByRole("button", { name: "Open project" }).click()
    await registration.waitFor({ state: "detached" })
    assert.deepEqual(
      (await readdir(join(data, "projects"))).filter((n) => n === "editorial" || n === "brand-studio"),
      ["editorial"]
    )
    await findProject.fill("studio-17")
    await findProject.press("Enter")
    await page.waitForURL("**/studio-17")
    await projects.locator('a[aria-current="page"][aria-label="studio-17"]').waitFor()
    const notes = apps.getByRole("link", { name: "Notes", exact: true })
    assert.equal(await notes.getAttribute("href"), "/studio-17/notes")
    await notes.click()
    await page.waitForURL("**/studio-17/notes")
    await baba.getByText("studio-17", { exact: true }).waitFor()
    await page.goBack()
    await page.waitForURL("**/studio-17")
    await projects.locator('a[aria-current="page"][aria-label="studio-17"]').waitFor()
    await page.setViewportSize({ width: 320, height: 640 })
    await baba.getByRole("button", { name: "Choose project · studio-17" }).click()
    await noOverflow()
    await projects.locator('a[aria-current="page"]').evaluate(async (row) => {
      const end = performance.now() + 3000
      while (true) {
        const { top, bottom } = row.getBoundingClientRect()
        const pane = row.closest(".pane")!.getBoundingClientRect()
        if (top >= pane.top - 1 && bottom <= pane.bottom + 1) return
        if (performance.now() > end) throw Error("The current project is outside the visible list")
        await new Promise(requestAnimationFrame)
      }
    })
    await choose("studio-2")
    await page.waitForURL("**/studio-2")
    await baba.getByRole("button", { name: "Choose project · studio-2" }).waitFor()
    assert.equal(await notes.getAttribute("href"), "/studio-2/notes")
    // Typing narrows the projects. What is not there leads to the folders, and Enter opens the one that is left.
    const chooser = baba.getByRole("dialog", { name: "Choose project" })
    const findPlace = chooser.getByRole("combobox")
    await baba.getByRole("button", { name: "Choose project · studio-2" }).click()
    await findPlace.fill("no such project")
    await chooser.getByText("No matching project").waitFor()
    await chooser.getByRole("button", { name: "Add project" }).click()
    await chooser.waitFor({ state: "detached" })
    await registration.getByRole("button", { name: "Choose this folder" }).waitFor()
    await page.keyboard.press("Escape")
    await registration.waitFor({ state: "detached" })
    await baba.getByRole("button", { name: "Choose project · studio-2" }).click()
    await findPlace.fill("studio-17")
    const match = chooser.getByRole("option", { name: "studio-17", exact: true })
    await match.waitFor()
    assert.equal(await chooser.getByRole("option").count(), 1)
    assert.equal(await findPlace.getAttribute("aria-activedescendant"), await match.getAttribute("id"))
    await findPlace.press("Enter")
    await page.waitForURL("**/studio-17")
    await baba.getByRole("button", { name: "Choose project · studio-17" }).click()
    await choose("empty")
    await page.waitForURL("**/empty")
    await baba.getByText("No babas installed").waitFor()
    await noOverflow()
    await page.setViewportSize({ width: 1280, height: 720 })
    await projects.getByRole("link", { name: "Personal", exact: true }).press("Enter")
    await page.waitForURL("**/personal")
    await apps.getByRole("link", { name: "Module" }).waitFor()
    assert.equal(await apps.getByRole("link", { name: "Promptware", exact: true }).count(), 0)
    await choose(basename(process.cwd()))
    await page.waitForURL((u) => u.pathname === "/" + basename(process.cwd()))
    await apps.getByRole("link", { name: "Promptware", exact: true }).waitFor()
    assert.equal(await apps.getByRole("link", { name: "Module" }).count(), 0)
    await page.reload()
    await apps.getByRole("link", { name: "Promptware", exact: true }).waitFor()
    await page.goBack()
    await page.waitForURL("**/personal")
    await apps.getByRole("link", { name: "Module" }).waitFor()
    await page.goto(origin + "/missing")
    await baba.getByText("Project unavailable").waitFor()
    await baba.getByRole("link", { name: "Show all" }).click()
    await page.waitForURL("**/")
    let updateChecks = 0
    await page.route("**/_/api/run", async (route) => {
      if (route.request().postDataJSON().name !== "updates") return route.continue()
      updateChecks++
      if (updateChecks === 1) return route.abort("internetdisconnected")
      return route.fulfill({ json: updateChecks === 2 ? "1.10.0" : "" })
    })
    await projects.getByRole("link", { name: "Settings", exact: true }).click()
    await page.waitForURL("**/settings")
    const version = Bun.spawnSync(["./dist/voss", "version"]).stdout.toString().trim()
    await baba.getByText(version, { exact: true }).waitFor()
    await baba.getByText("Couldn’t check for updates").waitFor()
    await baba.getByRole("button", { name: "Check for updates" }).click()
    const newer = baba.getByRole("link", { name: "Version 1.10.0 available" })
    assert.equal(await newer.getAttribute("href"), "https://github.com/alanremarc/babavoss/releases/tag/v1.10.0")
    await page.reload()
    await baba.getByText("No updates available").waitFor()
    await page.setViewportSize({ width: 320, height: 640 })
    await noOverflow()
    await reveal()
    const hudHome = stack.getByRole("link", { name: /^Home/ })
    await hudHome.locator("[data-slot=voss-mark]").waitFor()
    await hudHome.click()
    await home.waitFor()
    await noOverflow()
    assert.equal(page.url(), origin + "/")
    await page.goBack()
    await baba.getByText("No updates available").waitFor()
    await page.goForward()
    await home.waitFor()
    await page.setViewportSize({ width: 1280, height: 720 })
    await projects.getByRole("link", { name: "Settings", exact: true }).click()
    await baba.getByText("No updates available").waitFor()
    await editPin()
    const settingsPin = page.locator("#pin-dialog")
    await settingsPin.getByLabel("View name").fill("My settings")
    await settingsPin.getByRole("button", { name: "Pin view", exact: true }).click()
    await switchView.click({ button: "right" })
    await page.getByRole("menuitem", { name: "Edit pin" }).waitFor()
    await page.keyboard.press("Escape")
    await choose("All babas")
    await home.waitFor()
    await finder.fill("My settings")
    await baba.getByRole("link", { name: "My settings" }).locator("[data-slot=voss-mark]").waitFor()
    await baba.getByRole("button", { name: "Options for My settings" }).click()
    await baba.getByRole("button", { name: "Unpin", exact: true }).click()
    await baba.getByRole("link", { name: "My settings" }).waitFor({ state: "detached" })
    // Each opening of the settings asks once, and so does the change to a narrow window.
    assert.equal(updateChecks, 6)
    await page.unroute("**/_/api/run")
    await page.setViewportSize({ width: 1280, height: 720 })
    const searchBox = await bounds(finder)
    await finder.fill("Voss calls")
    const callsView = baba.getByRole("link", { name: "Voss calls", exact: true })
    const avatar = (target: ReturnType<typeof page.locator>) =>
      target
        .locator('[data-slot="session-avatar"]')
        .evaluate((svg) => [svg.style.getPropertyValue("--hue"), svg.innerHTML])
    const callsAvatar = await avatar(callsView)
    assert.equal(await callsView.getAttribute("href"), "/" + basename(process.cwd()) + "/diagnostics?view=calls")
    assert.deepEqual(await bounds(finder), searchBox)
    // The field names its lists, one for each group, and the view in one of them that Enter opens.
    await callsView.waitFor()
    const { lists, opens } = await finder.evaluate((field) => {
      const controlled = (field.getAttribute("aria-controls") ?? "").split(/\s+/).filter(Boolean)
      const active = document.getElementById(field.getAttribute("aria-activedescendant") ?? "")
      return {
        lists: controlled.map((id) => document.getElementById(id)?.contains(active)),
        opens: active?.querySelector("a")?.getAttribute("href"),
      }
    })
    assert(!lists.includes(undefined), "The field names a list that is not there")
    assert.equal(lists.filter(Boolean).length, 1)
    assert.equal(opens, await callsView.getAttribute("href"))
    await finder.press("Enter")
    await page.waitForURL(/diagnostics[?]view=calls/)
    await page.locator('#switch[aria-label*="Voss calls"]').waitFor()
    assert.deepEqual(await avatar(switchView), callsAvatar)
    await baba.getByRole("heading", { level: 1, name: "Voss calls" }).waitFor()
    await page.setViewportSize({ width: 320, height: 740 })
    await noOverflow()
    await reveal()
    await stack.getByRole("link", { name: /Diagnostics/ }).waitFor()
    assert((await bounds(stack))[2]! < 320)
    await noOverflow()
    await page.keyboard.press("Escape")
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(origin)
    await openBaba("Promptware")
    const browserFiles = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.request().postDataJSON()?.name === "repository.promptware.files"
    )
    await baba.getByRole("button", { name: "Back to All babas" }).click()
    await home.waitFor()
    await openBaba("Promptware")
    await openView("Skills")
    const cliFiles = Bun.spawnSync(
      ["./dist/voss", "--project", basename(process.cwd()), "repository", "promptware", "files"],
      {
        env: { ...process.env, BABAVOSS_DATA: data, BABAVOSS_PORT: "0", VOSS_THREADS: threads },
      }
    )
    assert.equal(cliFiles.exitCode, 0, cliFiles.stderr.toString())
    assert.deepEqual(await (await browserFiles).json(), JSON.parse(cliFiles.stdout.toString()))
    await page.waitForURL(/promptware[?]type=SKILL.md/)
    await baba.locator("#files button").first().waitFor()
    const contents = baba.getByRole("button", { name: "Contents", exact: true })
    const rail = baba.locator("#files")
    const skill = rail.getByRole("button", { name: "babavoss", exact: true })
    const repositorySkill = rail.getByRole("button", { name: "repository", exact: true })
    const diagnosticsMark = rail.getByRole("button", { name: "Open Diagnostics", exact: true })
    await diagnosticsMark.waitFor()
    const marks = (row: typeof skill) => row.locator("..").locator('[data-slot="session-avatar"]')
    assert.equal(await marks(repositorySkill).count(), 1)
    assert.equal(await marks(skill).count(), 1)
    assert.equal(await marks(rail.getByRole("button", { name: "skill-writer", exact: true })).count(), 0)
    await diagnosticsMark.hover()
    await baba.getByRole("tooltip", { name: "Diagnostics" }).waitFor()
    const markShape = await diagnosticsMark.locator("svg path").first().getAttribute("d")
    await diagnosticsMark.click()
    await page.waitForURL(origin + "/" + basename(process.cwd()) + "/diagnostics")
    await page.locator('#switch[aria-label*="Diagnostics"]').waitFor()
    assert.equal(await switchView.locator('[data-slot="session-avatar"] path').first().getAttribute("d"), markShape)
    await page.goBack()
    await page.waitForURL(/promptware[?]type=SKILL.md/)
    await repositorySkill.click()
    await page.waitForURL((u) => u.searchParams.get("file") === "examples/repository/SKILL.md")
    await page.goBack()
    await page.waitForURL(/promptware[?]type=SKILL.md/)
    assert.equal(await baba.locator("#type").count(), 0)
    await baba.getByRole("button", { name: "Show all promptware" }).waitFor()
    // Back comes before the change is drawn.
    await page.evaluate(async () => {
      const before = location.href
      history.pushState = function (...change) {
        delete (history as Partial<History>).pushState
        history.pushState(...change)
        queueMicrotask(() => {
          history.replaceState(history.state, "", before)
          window.dispatchEvent(new PopStateEvent("popstate"))
        })
      }
      await window.voss.frame.update({ type: null, file: "examples/repository/SKILL.md" })
    })
    await baba.getByRole("button", { name: "Show all promptware" }).waitFor()
    await contents.click()
    await baba.locator("#outline button").nth(1).click()
    await page.waitForURL((url) => url.searchParams.has("line"))
    const heading = baba.locator("article .passage")
    await heading.waitFor()
    const headingLine = await heading.getAttribute("data-line")
    assert.equal(headingLine, new URL(page.url()).searchParams.get("line"))
    await contents.click()
    await baba.getByRole("radio", { name: "Source" }).click()
    await baba.locator("#source button.active").waitFor()
    assert.equal(await baba.locator("#source button.active").getAttribute("data-line"), headingLine)
    await skill.click()
    await page.waitForURL((url) => url.searchParams.get("file") === "skills/babavoss/SKILL.md")
    await baba.locator("article").getByRole("button", { name: "conventions", exact: true }).click()
    await page.waitForURL((url) => url.searchParams.get("file") === "skills/babavoss/references/conventions.md")
    assert.equal(new URL(page.url()).searchParams.has("type"), false)
    const reference = rail.getByRole("button", { name: "Conventions" })
    await reference.and(rail.locator("button[aria-current=page]")).waitFor()
    await page.reload()
    await reference.and(rail.locator("button[aria-current=page]")).waitFor()
    await skill.click()
    await reference.click()
    await page.waitForURL((u) => u.searchParams.get("file") === "skills/babavoss/references/conventions.md")
    await rail.getByRole("button", { name: "skill-writer", exact: true }).click()
    await rail.getByRole("button", { name: "Instructions", exact: true }).waitFor()
    assert.equal(await reference.count(), 0)
    await skill.click()
    await page.waitForURL((url) => url.searchParams.get("file") === "skills/babavoss/SKILL.md")
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 720 })
      await baba.getByRole("button", { name: "Back to Promptware" }).click()
      await skill.click()
      await contents.click()
      await baba.locator("#outline button").nth(1).click()
      await baba.locator("article .passage").waitFor()
      assert(await baba.evaluate((el) => el.scrollWidth <= window.innerWidth))
      await page.goBack()
      await page.waitForURL((u) => !u.searchParams.has("line"))
    }
    await page.setViewportSize({ width: 1280, height: 720 })
    await reveal()
    assert.equal(await stack.getByRole("button", { name: "Close Home" }).count(), 0)
    // The plain address took over the entry that showed all calls.
    assert.equal(await stack.getByRole("link", { name: /Diagnostics/ }).count(), 1)
    await stack.getByRole("button", { name: /^Close Diagnostics$/ }).click()
    await page.reload()
    await baba.locator("#files button").first().waitFor()
    // A closed one stays gone after a reload.
    await switchView.press("Control+k")
    await stack.waitFor()
    assert.equal(await stack.getByRole("link", { name: /Diagnostics/ }).count(), 0)
    await page.keyboard.press("Escape")
    await switchView.focus()
    await switchView.press("Shift+F10")
    await page.getByRole("menuitem", { name: "Copy link" }).waitFor()
    await page.keyboard.press("Escape")
    await page.getByRole("menu").waitFor({ state: "detached" })
    const globalApps = apps
    const globalSearch = finder
    await pick(/^Home/)
    await finder.waitFor()
    await pick(/Promptware/)
    await page.waitForURL((u) => u.searchParams.has("file"))
    const sameDocument = await page.locator("html").elementHandle()
    const frameRequests: string[] = []
    const monitor = (r: import("playwright-core").Request) => {
      if (r.resourceType() === "document" || ["resource", "invoke"].includes(r.postDataJSON()?.op))
        frameRequests.push(r.url())
    }
    page.on("request", monitor)
    await baba.evaluate((_, path) => window.voss.open(path), "/" + basename(process.cwd()) + "/promptware")
    await baba.locator("#files button").first().waitFor()
    await page.waitForURL(origin + "/" + basename(process.cwd()) + "/promptware")
    assert(await sameDocument!.evaluate((e) => e.isConnected))
    assert.deepEqual(frameRequests, [])
    page.off("request", monitor)
    await page.goBack()
    await page.waitForURL((url) => url.searchParams.get("file") === "skills/babavoss/SKILL.md")
    await page.goForward()
    await page.waitForURL(origin + "/" + basename(process.cwd()) + "/promptware")
    assert(await baba.evaluate(() => document.fonts.check('13px "Inter Variable"')))
    await baba.locator("#search").press("ArrowDown")
    const projectInstructions = rail.getByRole("button", { name: "Project instructions", exact: true })
    assert(await projectInstructions.evaluate((el) => el === document.activeElement))
    await projectInstructions.press("ArrowDown")
    assert(
      await rail
        .locator("button")
        .nth(1)
        .evaluate((el) => el === document.activeElement)
    )
    await skill.click({ button: "right" })
    await baba.getByRole("menuitem", { name: "Open file" }).click()
    await page.waitForURL((u) => u.searchParams.get("file") === "skills/babavoss/SKILL.md")
    await page.goBack()
    await page.waitForURL(origin + "/" + basename(process.cwd()) + "/promptware")
    // The rows get fewer, and neither they nor the work move.
    const filesAt = async () => (await bounds(baba.locator("#files"))).slice(0, 3)
    const filesBox = await filesAt()
    const inspectorBox = await bounds(baba.locator("main"))
    const filter = baba.locator("#search")
    await filter.fill("Session Partner")
    await baba.locator("#path").getByText("skills/babavoss-sessions/SKILL.md").waitFor()
    assert.equal(await filter.inputValue(), "Session Partner")
    assert.deepEqual(await filesAt(), filesBox)
    assert.deepEqual(await bounds(baba.locator("main")), inspectorBox)
    await filter.fill("Missing phrase 127412")
    await baba.getByText("No match", { exact: true }).waitFor()
    assert.deepEqual(await filesAt(), filesBox)
    assert.deepEqual(await bounds(baba.locator("main")), inspectorBox)
    await filter.fill("")
    await page.waitForURL((url) => !url.searchParams.has("q"))
    await rail.getByRole("button", { name: "Project instructions", exact: true }).click()
    await contents.click()
    await baba.getByRole("radio", { name: "Source" }).click()
    await baba.locator("#source button").nth(1).click()
    await page.waitForURL(/line=2/)
    await page.goBack()
    await page.waitForURL((url) => !url.searchParams.has("line"))
    await page.goForward()
    await page.waitForURL(/line=2/)
    const editor = page.locator("#pin-dialog")
    const pinAction = async (name: string) => editor.getByRole("button", { name, exact: true }).click()
    await editPin()
    await editor.getByLabel("View name").fill("Rule under review")
    await pinAction("Pin view")
    await editor.waitFor({ state: "detached" })
    await switchView.click({ button: "right" })
    await page.getByRole("menuitem", { name: "Edit pin" }).waitFor()
    await page.keyboard.press("Escape")
    assert.deepEqual(await bounds(baba.locator("main")), inspectorBox)
    assert.equal(await baba.getByRole("button", { name: /Ask about/ }).count(), 0)
    // Keep the system clipboard untouched and check exactly what the HUD shares.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (url: string) => {
            document.body.dataset.copied = url
          },
        },
      })
    })
    await switchView.press("Control+k")
    await stack.getByRole("link", { name: /^Home/ }).click({ button: "right" })
    await page.getByRole("menuitem", { name: "Copy link" }).click()
    assert.equal(await page.locator("body").getAttribute("data-copied"), origin + "/")
    assert.match(page.url(), /promptware.*line=2/)
    await page.keyboard.press("Escape")
    await stack.waitFor({ state: "detached" })
    await switchView.click({ button: "right" })
    await page.getByRole("menuitem", { name: "Copy link" }).click()
    await page.getByText("Link copied", { exact: true }).waitFor()
    const copied = await page.locator("body").getAttribute("data-copied")
    assert.equal(copied, page.url())
    assert(copied)
    await page.goto(origin)
    await finder.waitFor()
    await openBaba("Promptware")
    const pins = baba.getByRole("region", { name: "Pinned", exact: true })
    await pins.getByRole("button", { name: "Options for Rule under review" }).click()
    await baba.getByRole("button", { name: "Refresh", exact: true }).click()
    await baba.getByText(/AGENTS.md · 2 · blank line/).waitFor()
    await page.keyboard.press("Escape")
    await openView("Rule under review")
    await page.locator('#switch[aria-label*="Rule under review"]').waitFor()
    await baba.locator("#source button.active").waitFor()
    assert.equal(page.url(), copied)
    await page.reload()
    await baba.locator("#source button.active").waitFor()
    assert.equal(new URL(page.url()).searchParams.get("line"), "2")
    await baba.locator("#source button").nth(2).click()
    await page.waitForURL(/line=3/)
    await switchView.click({ button: "right" })
    await page.getByRole("menuitem", { name: "Pin view" }).waitFor()
    await page.keyboard.press("Escape")
    await page.reload()
    await baba.locator("#source button.active").waitFor()
    await editPin()
    await pinAction("Pin as new")
    await editor.getByLabel("View name").fill("Separate view")
    await pinAction("Pin view")
    await editor.waitFor({ state: "detached" })
    await pick(/^Home/)
    await globalApps.getByRole("button", { name: "Views of Promptware" }).click()
    const globalPins = baba.getByRole("region", { name: "Pinned", exact: true })
    assert.equal(
      await globalPins.getByRole("link", { name: "Rule under review" }).getAttribute("href"),
      new URL(copied).pathname + new URL(copied).search
    )
    await globalPins.getByRole("link", { name: "Separate view" }).waitFor()
    await globalPins.getByRole("button", { name: "Options for Rule under review" }).click()
    await baba.getByText(/AGENTS.md · 2 · blank line/).waitFor()
    await page.keyboard.press("Escape")
    await baba.getByRole("dialog", { name: "Pin options" }).waitFor({ state: "detached" })
    await globalSearch.press("Escape")
    await globalApps.waitFor()
    await pick(/Separate view/)
    await page.waitForURL(/line=3/)
    const fourthLine = baba.locator("#source button").nth(3)
    await fourthLine.hover()
    await fourthLine.click()
    await page.waitForURL(/line=4/)
    await editPin()
    await pinAction("Update pin")
    await editor.waitFor({ state: "detached" })
    await page.locator('#switch[aria-label*="Separate view"]').waitFor()
    await editPin()
    await editor.getByLabel("View name").fill("Revised view")
    await pinAction("Rename")
    await page.locator('#switch[aria-label*="Revised view"]').waitFor()
    await page.goto(origin)
    await openBaba("Promptware")
    assert.match((await pins.getByRole("link", { name: "Revised view" }).getAttribute("href"))!, /line=4/)
    await pins.getByRole("button", { name: "Options for Revised view" }).click()
    await baba.getByRole("button", { name: "Unpin", exact: true }).click()
    await pins.getByRole("link", { name: "Revised view" }).waitFor({ state: "detached" })
    await finder.press("Escape")
    // Two views of one baba share a page and keep separate entries in a stable order.
    await openBaba("Promptware")
    await openView("Skills")
    await page.waitForURL(/type=SKILL.md/)
    await rail.locator("button").first().waitFor()
    const first = page.url()
    await pick(/^Home/)
    await finder.waitFor()
    await openBaba("Promptware")
    await openView("Rule under review")
    await page.waitForURL(copied)
    await reveal()
    const entries = stack.getByRole("link", { name: /Promptware/ })
    assert.deepEqual(
      await entries.evaluateAll((links) => links.slice(-2).map((link) => (link as HTMLAnchorElement).href)),
      [first, copied]
    )
    const shared = await page.locator("html").elementHandle()
    await stack.locator("a[href$='type=SKILL.md']").click()
    await page.waitForURL(first)
    assert(await shared!.evaluate((e) => e.isConnected))
    await reveal()
    assert.equal(await stack.locator("a[href$='type=SKILL.md']").getAttribute("aria-current"), "page")
    const open = await entries.count()
    await stack.getByRole("button", { name: "Close Rule under review" }).click()
    assert.equal(await entries.count(), open - 1)
    assert.equal(page.url(), first)
    await page.keyboard.press("Escape")

    // The page before stays until the reads of the next one have answered, for at most half a second.
    await page.goto(origin)
    await finder.waitFor()
    await apps.getByRole("link", { name: "Diagnostics", exact: true }).click()
    await baba.getByRole("heading", { name: "Diagnostics" }).waitFor()
    const drawn = () => page.evaluate(() => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0)
    await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length)
    await pick(/^Home/)
    await finder.waitFor()
    // The second time the answers of the first are there at once, whatever the reads take now.
    const held = Promise.withResolvers<void>()
    await page.route("**/_/page/run", async (route) => {
      if (route.request().postDataJSON().op === "invoke") await held.promise
      await route.continue()
    })
    await pick(/Diagnostics/)
    await baba.locator("svg.recharts-surface, [data-layout]").first().waitFor()
    await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length)
    assert((await drawn()) < 450, "The remembered view waited for its reads")
    held.resolve()
    await page.unrouteAll({ behavior: "wait" })
    // A baba that keeps no drafts for itself asks before its page goes, and closing it asks as well.
    await page.goto(origin + "/personal/module")
    await baba.getByText("Loaded module").waitFor()
    // A page that says nothing about its palette takes the one of the desktop.
    for (const [colorScheme, text] of [
      ["dark", "rgb(255, 255, 255)"],
      ["light", "rgb(0, 0, 0)"],
    ] as const) {
      await page.emulateMedia({ colorScheme })
      assert.equal(await baba.evaluate((e) => getComputedStyle(e).color), text)
    }
    await baba.evaluate(() => window.voss.hud.dirty(true))
    const questions: string[] = []
    page.once("dialog", (dialog) => {
      questions.push(dialog.type())
      void dialog.dismiss()
    })
    await pick(/^Home/)
    await baba.getByText("Loaded module").waitFor()
    assert.deepEqual(questions, ["beforeunload"])
    await reveal()
    const closeDraft = stack.getByRole("button", { name: "Close module" })
    page.once("dialog", (dialog) => void dialog.dismiss())
    await closeDraft.click()
    assert.equal(await closeDraft.count(), 1)
    page.once("dialog", (dialog) => void dialog.accept())
    await closeDraft.click()
    await page.waitForURL((u) => u.pathname !== "/personal/module")
    // An address without a baba says so and leads Home.
    errors.length = 0
    await page.goto(origin + "/personal/nowhere")
    await page.getByRole("alert").getByText("View unavailable").waitFor()
    await page.getByRole("button", { name: "Home" }).click()
    await finder.waitFor()

    const cli = (...args: string[]) =>
      Bun.spawnSync(["./dist/voss", ...args], {
        env: { ...process.env, BABAVOSS_DATA: data, BABAVOSS_PORT: "0", VOSS_THREADS: threads },
      })
    // A command says what it leads to before it starts.
    const silent = cli("diagnostics", "history", "retain", "--limit", "5")
    assert.equal(silent.exitCode, 1)
    assert.match(silent.stderr.toString(), /^Not started\.\nIt cannot be undone: .+\n.+: voss --destroys\n$/)
    assert.equal(cli("--destroys", "diagnostics", "history", "retain", "--limit", "5").exitCode, 1)
    const result = cli("diagnostics", "history", "list", "--outcome", "invalid_input")
    assert.equal(result.exitCode, 0)
    const refused = JSON.parse(result.stdout.toString()).items[0]
    assert.equal(refused.Operation, "diagnostics.history.retain")
    assert.equal(refused.Interface, "cli")
    await page.emulateMedia({ colorScheme: "dark" })
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      await noOverflow()
    }
    const diagnostics = origin + "/" + basename(process.cwd()) + "/diagnostics"
    await page.goto(diagnostics + "?id=" + refused.ID)
    const level = (name: string) => baba.getByRole("heading", { level: 1, name, exact: true })
    const row = (id: string) => baba.locator(`[data-object="${id}"]`)
    const back = (name: string) => baba.getByRole("button", { name: "Back to " + name, exact: true }).click()
    await level(refused.Operation).waitFor()
    await baba.getByText(refused.ID, { exact: true }).waitFor()
    // A call leads to the others like it, and each level names the one above.
    await row(refused.Operation + " invalid_input").click()
    await page.waitForURL((u) => u.searchParams.get("outcome") === "invalid_input" && !u.searchParams.has("id"))
    await page.reload()
    await level("Invalid input").waitFor()
    await row(refused.ID).click()
    await level(refused.Operation).waitFor()
    await back("Invalid input")
    await level("Invalid input").waitFor()
    await back("Diagnostics")
    await level("Diagnostics").waitFor()
    const found = cli("diagnostics", "threads", "problems")
    assert.equal(JSON.parse(found.stdout.toString()).problems[0].id, "missing-path")
    assert.doesNotMatch(found.stdout.toString(), /private-command/)
    assert.equal(
      cli("diagnostics", "notes", "leave", "--text", "The build hides its error.", "--thread", "t").exitCode,
      0
    )
    // One thread's problem is no pattern across threads, so it waits among all of them.
    await page.goto(diagnostics)
    await level("Diagnostics").waitFor()
    await baba.getByText("Problems across threads").waitFor()
    assert.equal(await row("missing-path").count(), 0)
    await row("problems").click()
    await row("missing-path").click()
    await page.waitForURL((u) => u.searchParams.get("problem") === "missing-path")
    await baba.locator(".recharts-bar-rectangle path").first().waitFor()
    await row("t").click()
    await level("Port the reader").waitFor()
    await baba.getByRole("region", { name: "Notes" }).getByText("The build hides its error.").waitFor()
    // Coming back keeps the row that was opened in focus, and the browser returns to the same thread.
    await back("Path doesn't exist")
    await baba.locator('[data-object="t"]:focus').waitFor()
    await page.goBack()
    await level("Port the reader").waitFor()
    await page.goto(diagnostics + "?thread=gone")
    await level("Untitled thread").waitFor()
    await back("Diagnostics")
    await row("notes").click()
    await baba.locator("[data-object]").getByText("The build hides its error.").click()
    await level("Note").waitFor()
    await row("t").getByText("Port the reader").waitFor()
    const closed = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.request().postDataJSON()?.name === "diagnostics.notes.close"
    )
    await baba.getByRole("button", { name: "Close note" }).click()
    assert.equal((await closed).status(), 200)
    await level("Notes").waitFor()
    await baba.getByText("None", { exact: true }).waitFor()
    assert.equal(cli("diagnostics", "notes", "list").stdout.toString().trim(), "[]")
    await page.goto(diagnostics + "?view=calls")
    await baba.getByRole("button", { name: "Retention" }).click()
    await baba.getByRole("spinbutton").fill("250")
    await baba.getByRole("button", { name: "Reduce history" }).click()
    await baba.getByRole("dialog").waitFor({ state: "hidden" })
    assert.equal(JSON.parse(cli("diagnostics", "history", "list").stdout.toString()).limit, 250)
    await baba.getByRole("searchbox", { name: "Find a call" }).fill("invalid_input")
    await row(refused.ID).waitFor()
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await noOverflow()
    }
    await page.setViewportSize({ width: 1280, height: 720 })
    // A baba asks for less than Home does, and everybody sees the avatar where it was left.
    await page.goto(diagnostics)
    assert.equal(
      await page.evaluate(async () => {
        const headers = { "X-Voss": "1", "Content-Type": "application/json" }
        const body = JSON.stringify({ op: "resource", url: "/", name: "environment" })
        return (await fetch("/_/page/run", { method: "POST", headers, body })).status
      }),
      403
    )
    errors.length = 0
    await switchView.focus()
    const stored = page.waitForResponse((r) => r.request().postDataJSON()?.name === "hud.position" && r.ok())
    await page.keyboard.press("ArrowUp")
    await stored
    const spot = await switchView.boundingBox()
    await page.goto(origin)
    await finder.waitFor()
    assert.deepEqual(await switchView.boundingBox(), spot)
    await menu("Lock Voss")
    await access.waitFor()
    await tokenOption.click()
    await tokenInput.fill((await readFile(join(data, "voss.token"), "utf8")).trim())
    await page.getByRole("button", { name: "Connect with token" }).click()
    await apps.getByRole("link", { name: "Promptware", exact: true }).waitFor()
    // A locked browser that comes by an older link keeps the view it asked for and signs in with the keys alone. What the
    // former address once stored goes away.
    const older = (take: number) => "/studio-18/stage?shot=harbor%2Fdawn.svg&take=" + take
    const stale = "voss_" + new URL(former).host.replace(":", "_")
    if (!https)
      await page
        .context()
        .addCookies([{ name: stale, value: "stale", url: former, httpOnly: true, sameSite: "Strict" }])
    await menu("Lock Voss")
    await access.waitFor()
    await page.goto(former + older(1))
    await tokenOption.press("Enter")
    await tokenInput.and(baba.locator(":focus")).waitFor()
    assert.equal(page.url(), origin + older(1))
    assert.deepEqual([await ofVoss(origin), await ofVoss(preview.url.href)], [0, 0])
    await page.keyboard.insertText((await readFile(join(data, "voss.token"), "utf8")).trim())
    await page.keyboard.press("Enter")
    await picture.waitFor()
    assert.equal(page.url(), origin + older(1))
    // The next one opens at once, typed or followed from another site, which keeps the cookie of Voss back at first.
    await page.goto(former + older(2))
    await picture.waitFor()
    assert.equal(page.url(), origin + older(2))
    await page.goto(preview.url.href)
    await page.evaluate(
      (url) => document.body.insertAdjacentHTML("beforeend", `<a href="${url}">Older</a>`),
      former + older(3)
    )
    // A visit is saved a moment later. After the lock it would be refused.
    const visited = page.waitForResponse((r) => {
      const asked = r.url().endsWith("/_/page/run") && r.request().postDataJSON()
      return asked && asked.op === "visit" && asked.url === older(3)
    })
    const asked: string[] = []
    const ask = (r: Answer) => {
      if (r.url().endsWith("/_/access")) asked.push(r.request().method() + " " + r.status())
    }
    page.on("response", ask)
    await page.getByRole("link", { name: "Older" }).click()
    await picture.waitFor()
    assert.equal(page.url(), origin + older(3))
    await visited
    page.off("response", ask)
    assert.deepEqual(asked, ["HEAD 204"], "The access page asks once, and nobody else")
    if (!https) {
      await page.goto(former)
      await page.waitForURL(origin + "/")
      await finder.waitFor()
    }
    // The lock holds for older links too, and a finger can ask for access again.
    await menu("Lock Voss")
    await access.waitFor()
    await page.goto(former + older(4))
    const [x, y] = middle(await bounds(access))
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await picture.waitFor()
    assert.equal(page.url(), origin + older(4))
    assert(!previewed.withCookie, "A preview got the cookie of Voss")
    await testFace(page, origin, films)
    assert.deepEqual(errors, [])
    console.log("Player browser checks passed")
  } catch (e) {
    for (const ctx of browser.contexts())
      for (const p of ctx.pages())
        for (const f of p.frames())
          console.error(f.url(), (await f.locator("body").innerText({ timeout: 1000 })).slice(0, 240))
    throw e
  } finally {
    await browser.close()
  }
} finally {
  proc.kill()
  preview.stop(true)
  await proc.exited
  await rm(data, { recursive: true, force: true })
}
