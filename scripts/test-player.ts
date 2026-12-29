// Browser smoke tests against an isolated player and a disposable notebook.
import { strict as assert } from "node:assert"
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { chromium } from "playwright-core"
import { testBrowserHome } from "./test-https.ts"
import { buildUI } from "./build-ui.ts"

const data = await mkdtemp(join(tmpdir(), "voss-browser-"))
// Keep OS prompts off the developer's desktop. Only these test processes see this PATH.
const dialog = process.platform === "darwin" ? "osascript" : "zenity"
await writeFile(
  join(data, dialog),
  `#!/bin/sh
case "$*" in
  *--file-selection*|*"choose folder"*) cat "$BABAVOSS_DATA/folder"; exit 0 ;;
esac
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
    await writeFile(join(app, "index.html"), '<script src="/_/sdk.js"></script><body>' + name + '</body>')
  }
  await symlink(folder, join(data, "projects", name))
}
// Only this disposable registered project has a predictable branch and linked checkout.
const gitFolder = join(data, "fixtures", "studio-1", "checkout")
const linkedFolder = join(data, "fixtures", "proofs")
function gitFixture(...args: string[]) {
  const result = Bun.spawnSync(["git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
    "-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], {cwd:gitFolder})
  assert.equal(result.exitCode, 0, result.stderr.toString())
}
gitFixture("init", "-b", "main")
gitFixture("commit", "--allow-empty", "-m", "fixture")
gitFixture("worktree", "add", "-b", "review/copy", linkedFolder)
// Exercise both installed layouts without writing to the source directory.
for (const layout of ["starter", "reader"]) {
  const starter = join(data, "skills", "fixture", "babas", layout)
  const source = join(import.meta.dir, "../skills/baba-ui/assets", layout)
  await mkdir(starter, { recursive: true })
  for (const name of ["index.html", "views.json"]) await copyFile(join(source, name), join(starter, name))
  await buildUI(join(source, "main.tsx"), join(starter, "assets/build"), "app")
}
// Keep geometry tests deterministic offline, including actual overflowing lists.
if (!process.env.LIVE_GITHUB) {
  const runs = Array.from({ length: 28 }, (_, i) => ({
    id: 100 + i,
    run_number: 80 - i,
    name: "Release",
    path: ".github/workflows/release.yml",
    display_title: "Release build " + i,
    head_sha: "123456789ab",
    head_branch: "main",
    event: "push",
    created_at: "2026-01-02T03:04:00Z",
    conclusion: i === 1 ? "failure" : "success",
  }))
  const jobs = [
    {
      id: 1,
      name: "check",
      conclusion: "success",
      steps: Array.from({ length: 32 }, (_, i) => ({ name: "Step " + i, conclusion: "success" })),
    },
  ]
  const commits = [
    {
      sha: "123456789ab",
      author: { login: "Ari" },
      commit: {
        message: "Publish updated documentation",
        committer: { date: new Date().toISOString() },
        author: { name: "Ari" },
      },
    },
    {
      sha: "abcd123456",
      author: { login: "Sam" },
      commit: { message: "Adjust issue list", committer: { date: new Date().toISOString() }, author: { name: "Sam" } },
    },
  ]
  const issues = [
    {
      number: 7,
      title: "Refresh the example library",
      created_at: "2026-01-02T03:04:00Z",
      state: "open",
      comments: 2,
      user: { login: "Ari" },
      labels: [{ name: "design" }],
      body: "Open the **library**.",
    },
    {
      number: 9,
      title: "Resolve layout shifts",
      created_at: "2026-01-02T04:04:00Z",
      state: "closed",
      comments: 1,
      user: { login: "Sam" },
      labels: [],
      body: "Closed",
    },
  ]
  const fakeGh = `#!/bin/sh
case "$*" in
  */actions/runs/*/jobs) echo '${JSON.stringify({ jobs })}' ;;
  */actions/runs*) echo '${JSON.stringify({ workflow_runs: runs })}' ;;
  */issues*) echo '${JSON.stringify(issues)}' ;;
  */commits*) echo '${JSON.stringify(commits)}' ;;
  *babavoss) echo '{"stargazers_count":0,"forks_count":0}' ;;
  *) exit 1 ;;
esac
`
  await writeFile(join(data, "gh"), fakeGh, { mode: 0o700 })
}
const https = process.env.TEST_HTTPS === "1"
const browserEnv = https ? testBrowserHome(data) : process.env
const proc = Bun.spawn(["./dist/voss", "serve"], {
  env: { ...process.env, PATH: data + ":" + process.env.PATH, BABAVOSS_DATA: data, BABAVOSS_PORT: "0" },
  stdout: "pipe",
  stderr: "inherit",
})
try {
  const { value } = await proc.stdout.getReader().read()
  const origin = new URL(new TextDecoder().decode(value).split(" ")[1]!).origin
  if (https) assert.match(origin, /^https:\/\/voss\.localhost:\d+$/)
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
      if (response.status() >= 400 && !(response.url().endsWith("/_/api/apps") && response.status() === 401))
        errors.push(String(response.status()) + " " + response.url())
    })
    const baba = page.frameLocator("iframe:not([hidden])")
    const bounds = async (target: ReturnType<typeof page.locator>) => {
      await target.waitFor()
      return target.evaluate(async (el) => {
        await document.fonts.ready
        const { x, y, width, height } = el.getBoundingClientRect()
        return [x, y, width, height, el.clientWidth]
      })
    }
    const noOverflow = async () => {
      for (const frame of page.frames()) {
        if (frame !== page.mainFrame() && !(await (await frame.frameElement()).isVisible())) continue
        const size = await frame.evaluate(async () => {
          await document.fonts.ready
          return [document.documentElement.scrollWidth, innerWidth] as const
        })
        assert(size[0] <= size[1], "Unexpected horizontal scrolling at " + size[1])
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
    await page.route("**/_/access", async (route) => {
      await pending.promise
      await route.abort()
    }, { times: 1 })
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
    await baba.getByText("module", { exact: true }).waitFor()
    const switchView = page.locator("#switch")
    const stack = page.getByRole("navigation", {name:"Open babas"})
    const menu = async (name: string | RegExp) => {
      await switchView.click({button:"right"})
      await page.getByRole("menuitem", {name}).click()
    }
    const editPin = () => menu(/^(Pin view|Edit pin)$/)
    const mark = await bounds(switchView)
    const surface = page.locator("iframe:not([hidden])")
    assert.deepEqual((await bounds(surface)).slice(0, 4), [0, 0, 1280, 720])
    assert.equal(mark[0]! + mark[2]! / 2, 640)
    assert(mark[1]! > 640 && mark[3]! >= 44)
    await page.mouse.move(640, mark[1]! + mark[3]! / 2)
    await page.mouse.down()
    await page.mouse.move(1279, 1, { steps: 6 })
    await page.mouse.up()
    assert.equal(await stack.count(), 0)
    const dragged = await bounds(switchView)
    assert(dragged[0]! > 1200 && dragged[1]! < 20)
    await page.reload()
    await baba.getByText("module", { exact: true }).waitFor()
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
    await baba.getByText("module", { exact: true }).click()
    await baba.getByText("Loaded module").waitFor()
    // A view without a description uses the baba title. The duplicate label must not widen the HUD.
    await page.setViewportSize({ width: 390, height: 844 })
    await noOverflow()
    assert.equal((await bounds(page.locator("iframe")))[2], 390)
    await baba.locator("body").evaluate(async () => {
      if ("agent" in window.voss) throw Error("Unexpected agent interface")
      await window.voss.hud.describe({
        title: "Module",
        attention: [
          { key: "missing", reason: "Check missing document", url: "/personal/starter?item=deleted" },
        ],
      })
    })
    await page.locator('#switch[aria-label*="Needs attention"]').waitFor()
    await menu("Check missing document")
    await page.waitForURL("**/starter?item=deleted")
    await page.setViewportSize({ width: 1280, height: 720 })
    await baba.getByRole("button", { name: "All documents" }).click()
    await page.waitForURL("**/personal/starter")
    await baba.getByRole("heading", { name: "Outline" }).waitFor()
    await baba.getByRole("button", { name: /Credits/ }).click()
    await page.waitForURL("**/starter?item=credits")
    await page.reload()
    await baba.getByRole("heading", { name: "Credits" }).waitFor()
    await page.goto(origin + "/personal/reader?walk=ridge&section=pack")
    await baba.locator("article [aria-current]").getByText("Packing list").waitFor()
    await baba.getByRole("button", { name: /Lake circuit/ }).click()
    await page.waitForURL("**/personal/reader?walk=lake")
    await page.goBack()
    await baba.locator("article [aria-current]").getByText("Packing list").waitFor()
    await page.goto(origin)
    const finder = baba.getByRole("searchbox", { name: "Find a view" })
    await finder.waitFor()
    const apps = baba.getByRole("region", { name: "Babas", exact: true })
    const openBaba = async (name: string) => apps.getByRole("button", { name, exact: true }).click()
    const openView = async (name: string) => baba.getByRole("link", { name, exact: true }).click()
    assert.equal(await page.locator(".rail, #guide, #about").count(), 0)
    const home = baba.getByRole("heading", { name: "All babas", exact: true })
    await home.waitFor()
    assert.equal(await page.locator("#switch [data-slot=voss-mark]").count(), 1)
    const projects = baba.getByRole("navigation", { name: "Project navigation" })
    const choose = (name: string) => projects.getByRole("link", { name, exact: true }).click()
    const findProject = finder
    const list = projects.locator(".scroll-fade")
    await projects.locator("[data-fade-bottom]:not([data-fade-top])").waitFor()
    assert.notEqual(await list.evaluate((pane) => getComputedStyle(pane).maskImage), "none")
    await list.evaluate((pane) => { pane.scrollTop = pane.scrollHeight })
    await projects.locator("[data-fade-top]:not([data-fade-bottom])").waitFor()
    const resize = baba.getByRole("separator", {name:"Resize sidebar"})
    const initialWidth = (await bounds(projects))[2]!
    await resize.press("ArrowRight")
    assert.equal((await bounds(projects))[2], initialWidth+12)
    await baba.getByRole("button",{name:"Collapse sidebar"}).click()
    await projects.waitFor({state:"hidden"})
    await baba.getByRole("button",{name:"Expand sidebar"}).click()
    assert.equal((await bounds(projects))[2], initialWidth+12)
    const folder = join(data, "Brand Studio")
    const brief = join(folder, "skills", "editorial", "babas", "brief")
    await mkdir(brief, { recursive: true })
    await writeFile(join(brief, "index.html"), '<script src="/_/sdk.js"></script><body>Studio brief</body>')
    const chooser = join(data, "folder")
    await writeFile(chooser, folder)
    const addProject = projects.getByRole("button", { name: "Add project" })
    const registration = baba.getByRole("dialog", { name: "Add project" })
    const projectName = registration.getByLabel("Project name")
    const confirmProject = registration.getByRole("button", { name: "Add project" })
    await finder.fill("review/copy")
    await finder.press("Enter")
    await page.waitForURL("**/studio-1@proofs")
    const worktreePath = await realpath(linkedFolder)
    await baba.locator("footer").getByRole("button", { name: worktreePath, exact: true }).click()
    await baba.getByRole("dialog", { name: "Directory path" }).getByText(worktreePath, { exact: true }).waitFor()
    await page.keyboard.press("Escape")
    const across = baba.getByRole("region", {name:"Across studio-1"})
    assert.equal(await across.getByRole("link", {name:"notes"}).getAttribute("href"), "/studio-1/notes")
    await baba.getByRole("link", {name:"Settings"}).click()
    await page.waitForURL("**/settings?project=studio-1%40proofs")
    await baba.getByRole("link", {name:"Home", exact:true}).click()
    await page.waitForURL("**/studio-1@proofs")
    await choose("All babas")
    await writeFile(chooser, linkedFolder)
    await addProject.click()
    await registration.getByRole("button", { name: "Open project" }).click()
    await page.waitForURL("**/studio-1@proofs")
    await across.waitFor()
    {
      const nav = projects
      const proof = nav.getByRole("link", { name: "proofs", exact: true })
      const geometry = await proof.evaluate((item) => {
        const style = getComputedStyle(item)
        const box = item.getBoundingClientRect()
        return {
          pill: parseFloat(style.borderRadius) >= box.height / 2,
          height: box.height,
          edge: style.borderLeftWidth,
          gap: box.top - item.previousElementSibling!.getBoundingClientRect().bottom,
        }
      })
      assert(geometry.pill && geometry.edge === "0px")
      assert.equal(geometry.height, 30)
      assert.equal(geometry.gap, 1)
    }
    await finder.fill("Promptware")
    await baba.getByRole("heading",{name:"Search results"}).waitFor()
    await apps.getByRole("button",{name:"Promptware",exact:true}).first().waitFor()
    await finder.press("Escape")
    await across.waitFor()
    await choose("All babas")
    await writeFile(chooser, folder)
    await addProject.click()
    assert.equal(await projectName.inputValue(), "brand-studio")
    await registration.getByText("1 baba").waitFor()
    await registration.getByRole("button", { name: "Cancel" }).click()
    assert(!(await readdir(join(data, "projects"))).includes("brand-studio"))
    await page.setViewportSize({ width: 390, height: 720 })
    await baba.getByRole("button", { name: "Choose project · All babas" }).click()
    await addProject.click()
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
    await registration.getByRole("button", { name: "Open project" }).click()
    await registration.waitFor({ state: "detached" })
    assert.deepEqual((await readdir(join(data, "projects"))).filter((n) => n === "editorial" || n === "brand-studio"), ["editorial"])
    await findProject.fill("studio-17")
    await findProject.press("Enter")
    await page.waitForURL("**/studio-17")
    await projects.locator('a[aria-current="page"][aria-label="studio-17"]').waitFor()
    const notes = apps.getByRole("link", { name: "notes", exact: true })
    assert.equal(await notes.getAttribute("href"), "/studio-17/notes")
    await notes.click()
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
        const pane = row.closest(".scroll-fade")!.getBoundingClientRect()
        if (top >= pane.top - 1 && bottom <= pane.bottom + 1) return
        if (performance.now() > end) throw Error("The current project is outside the visible list")
        await new Promise(requestAnimationFrame)
      }
    })
    await choose("studio-2")
    await page.waitForURL("**/studio-2")
    await baba.getByRole("button", { name: "Choose project · studio-2" }).waitFor()
    assert.equal(await notes.getAttribute("href"), "/studio-2/notes")
    await baba.getByRole("button", { name: "Choose project · studio-2" }).click()
    await choose("empty")
    await page.waitForURL("**/empty")
    await baba.getByText("No babas installed").waitFor()
    await noOverflow()
    await page.setViewportSize({ width: 1280, height: 720 })
    await projects.getByRole("link", { name: "Personal", exact: true }).press("Enter")
    await page.waitForURL("**/personal")
    await apps.getByRole("link", { name: "module" }).waitFor()
    assert.equal(await apps.getByRole("button", { name: "Promptware" }).count(), 0)
    await choose(basename(process.cwd()))
    await page.waitForURL((u) => u.pathname === "/" + basename(process.cwd()))
    await apps.getByRole("button", { name: "Promptware" }).waitFor()
    assert.equal(await apps.getByRole("link", { name: "module" }).count(), 0)
    await page.reload()
    await apps.getByRole("button", { name: "Promptware" }).waitFor()
    await page.goBack()
    await page.waitForURL("**/personal")
    await apps.getByRole("link", { name: "module" }).waitFor()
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
    await baba.getByRole("link", { name: "Settings", exact: true }).click()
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
    await switchView.hover()
    const hudHome = stack.getByRole("link").first()
    await hudHome.locator("[data-slot=voss-mark]").waitFor()
    await hudHome.click()
    await home.waitFor()
    await noOverflow()
    assert.equal(page.url(), origin + "/")
    await page.goBack()
    await baba.getByText("No updates available").waitFor()
    await page.goForward()
    await home.waitFor()
    await page.setViewportSize({width:1280,height:720})
    await baba.getByRole("link", { name: "Settings", exact: true }).click()
    await baba.getByText("No updates available").waitFor()
    await editPin()
    const settingsPin = page.locator("#pin-dialog")
    await settingsPin.getByLabel("View name").fill("My settings")
    await settingsPin.getByRole("button", { name: "Pin view", exact: true }).click()
    await switchView.click({button:"right"})
    await page.getByRole("menuitem",{name:"Edit pin"}).waitFor()
    await page.keyboard.press("Escape")
    await openView("Home")
    await home.waitFor()
    await finder.fill("My settings")
    await baba.getByRole("link", { name: "My settings" }).locator("[data-slot=voss-mark]").waitFor()
    await baba.getByRole("button", { name: "Options for My settings" }).click()
    await baba.getByRole("button", { name: "Unpin", exact: true }).click()
    await baba.getByRole("link", { name: "My settings" }).waitFor({ state: "detached" })
    assert.equal(updateChecks, 5)
    await page.unroute("**/_/api/run")
    await page.setViewportSize({ width: 1280, height: 720 })
    const searchBox = await bounds(finder)
    await finder.fill("Failed releases")
    const releaseView = baba.getByRole("link", { name: "Failed releases", exact: true })
    const avatar = (target: ReturnType<typeof page.locator>) =>
      target.locator('[data-slot="session-avatar"]').evaluate((svg) => [svg.style.getPropertyValue("--hue"), svg.innerHTML])
    const deploymentAvatar = await avatar(releaseView)
    assert.equal(await releaseView.getAttribute("href"), "/" + basename(process.cwd()) + "/deployment?result=failure")
    assert.deepEqual(await bounds(finder), searchBox)
    await finder.press("Enter")
    await page.waitForURL(/deployment[?]result=failure/)
    await page.locator('#switch[aria-label*="Failed releases"]').waitFor()
    assert.deepEqual(await avatar(switchView), deploymentAvatar)
    await baba.locator("#result").waitFor()
    await page.setViewportSize({ width: 320, height: 740 })
    await noOverflow()
    await switchView.hover()
    await stack.getByRole("link",{name:/Deployment/}).waitFor()
    assert((await bounds(stack))[2]! < 320)
    await noOverflow()
    await page.keyboard.press("Escape")
    await page.setViewportSize({ width: 1280, height: 720 })
    assert.equal(await page.getByRole("button", { name: "Threads" }).count(), 0)
    await page.goto(origin)
    await openBaba("Promptware")
    const browserFiles = page.waitForResponse((response) =>
      response.request().method() === "POST" && response.request().postDataJSON()?.name === "repository.promptware.files")
    await openView("Skills")
    const cliFiles = Bun.spawnSync(["./dist/voss", "--project", basename(process.cwd()), "repository", "promptware", "files"], {
      env: { ...process.env, BABAVOSS_DATA: data, BABAVOSS_PORT: "0" },
    })
    assert.equal(cliFiles.exitCode, 0, cliFiles.stderr.toString())
    assert.deepEqual(await (await browserFiles).json(), JSON.parse(cliFiles.stdout.toString()))
    await page.waitForURL(/promptware[?]type=SKILL.md/)
    await baba.locator("#files button").first().waitFor()
    const contents = baba.getByRole("button", { name: "Contents", exact: true })
    const rail = baba.locator("#files")
    const skill = rail.getByRole("button", { name: "baba-ui", exact: true })
    const repositorySkill = rail.getByRole("button", { name: "repository", exact: true })
    const deploymentMark = rail.getByRole("button", { name: "Open Deployment", exact: true })
    await deploymentMark.waitFor()
    const marks = (row: typeof skill) => row.locator("..").locator('[data-slot="session-avatar"]')
    assert.equal(await marks(repositorySkill).count(), 3)
    assert.equal(await marks(rail.getByRole("button", { name: "asombro", exact: true })).count(), 1)
    assert.equal(await marks(skill).count(), 0)
    await deploymentMark.hover()
    await baba.getByRole("tooltip", { name: "Deployment" }).waitFor()
    const markShape = await deploymentMark.locator("svg path").first().getAttribute("d")
    await deploymentMark.click()
    await page.waitForURL(origin + "/" + basename(process.cwd()) + "/deployment")
    await page.locator('iframe:not([hidden])[title="Deployment"]').waitFor()
    assert.equal(await switchView.locator('[data-slot="session-avatar"] path').first().getAttribute("d"), markShape)
    await page.goBack()
    await page.waitForURL(/promptware[?]type=SKILL.md/)
    await repositorySkill.click()
    await page.waitForURL((u) => u.searchParams.get("file") === "examples/repository/SKILL.md")
    await page.goBack()
    await page.waitForURL(/promptware[?]type=SKILL.md/)
    assert.equal(await baba.locator("#type, aside").count(), 0)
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
    await page.waitForURL((url) => url.searchParams.get("file") === "skills/baba-ui/SKILL.md")
    await baba.locator("article").getByRole("button", { name: "conventions", exact: true }).click()
    await page.waitForURL((url) => url.searchParams.get("file") === "skills/baba-ui/references/conventions.md")
    assert.equal(new URL(page.url()).searchParams.has("type"), false)
    const reference = rail.getByRole("button", { name: "Conventional Voss UI" })
    await reference.and(rail.locator("button[aria-current=page]")).waitFor()
    await page.reload()
    await reference.and(rail.locator("button[aria-current=page]")).waitFor()
    await skill.click()
    await reference.click()
    await page.waitForURL((u) => u.searchParams.get("file") === "skills/baba-ui/references/conventions.md")
    await rail.getByRole("button", { name: "skill-writer", exact: true }).click()
    await rail.getByRole("button", { name: "Instructions", exact: true }).waitFor()
    assert.equal(await reference.count(), 0)
    await skill.click()
    await page.waitForURL((url) => url.searchParams.get("file") === "skills/baba-ui/SKILL.md")
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 720 })
      await baba.getByRole("button", { name: "Promptware", exact: true }).click()
      await rail.locator("button[aria-current=page]").waitFor()
      await page.keyboard.press("Escape")
      await contents.click()
      await baba.locator("#outline button").nth(1).click()
      await baba.locator("article .passage").waitFor()
      assert(await baba.locator("body").evaluate((el) => el.scrollWidth <= window.innerWidth))
      await page.goBack()
      await page.waitForURL((u) => !u.searchParams.has("line"))
    }
    await page.setViewportSize({width:1280,height:720})
    await switchView.hover()
    await stack.waitFor()
    assert.equal(await stack.getByRole("button",{name:"Close Home"}).count(),0)
    await stack.getByRole("button",{name:"Close Deployment"}).click()
    await page.reload()
    await baba.locator("#files button").first().waitFor()
    assert.equal(await page.locator("iframe").count(),1)
    await switchView.press("Control+k")
    await stack.waitFor()
    assert.equal(await stack.getByRole("link",{name:/Deployment/}).count(),0)
    await page.keyboard.press("Escape")
    await switchView.focus()
    await switchView.press("Shift+F10")
    await page.getByRole("menuitem", { name: "Copy link" }).waitFor()
    await page.keyboard.press("Escape")
    await page.getByRole("menu").waitFor({ state: "detached" })
    const globalApps = apps
    const globalSearch = finder
    await switchView.click()
    await finder.waitFor()
    await switchView.click()
    await page.waitForURL((u) => u.searchParams.has("file"))
    const sameDocument = await page.frameLocator("iframe:not([hidden])").locator("html").elementHandle()
    const frameRequests: string[] = []
    const monitor = (r: import("playwright-core").Request) => {
      if (r.resourceType() === "document" || ["resource", "invoke"].includes(r.postDataJSON()?.op)) frameRequests.push(r.url())
    }
    page.on("request", monitor)
    await baba.locator("body").evaluate((_,path) => window.voss.open(path), "/"+basename(process.cwd())+"/promptware")
    await baba.locator("#files button").first().waitFor()
    await page.waitForURL(origin + "/" + basename(process.cwd()) + "/promptware")
    assert(await sameDocument.evaluate((e) => e.isConnected))
    assert.deepEqual(frameRequests, [])
    page.off("request", monitor)
    await page.goBack()
    await page.waitForURL((url) => url.searchParams.get("file") === "skills/baba-ui/SKILL.md")
    await page.goForward()
    await page.waitForURL(origin + "/" + basename(process.cwd()) + "/promptware")
    assert(await baba.locator("body").evaluate(() => document.fonts.check('13px "Inter Variable"')))
    await baba.locator("#search").press("ArrowDown")
    const projectInstructions = rail.getByRole("button", { name: "Project instructions", exact: true })
    assert(await projectInstructions.evaluate((el) => el === document.activeElement))
    await projectInstructions.press("ArrowDown")
    assert(await rail.locator("button").nth(1).evaluate((el) => el === document.activeElement))
    await skill.click({ button: "right" })
    await baba.getByRole("menuitem", { name: "Open file" }).click()
    await page.waitForURL((u) => u.searchParams.get("file") === "skills/baba-ui/SKILL.md")
    await page.goBack()
    await page.waitForURL(origin + "/" + basename(process.cwd()) + "/promptware")
    const filesBox = await bounds(baba.locator("#files"))
    const inspectorBox = await bounds(baba.locator("#source"))
    const filter = baba.locator("#search")
    await filter.fill("Session Partner")
    await baba.locator("#path").getByText("skills/babavoss/SKILL.md").waitFor()
    assert.equal(await filter.inputValue(), "Session Partner")
    assert.deepEqual(await bounds(baba.locator("#files")), filesBox)
    assert.deepEqual(await bounds(baba.locator("#source")), inspectorBox)
    await filter.fill("Missing phrase 127412")
    await baba.getByText("No match", { exact: true }).waitFor()
    assert.deepEqual(await bounds(baba.locator("#files")), filesBox)
    assert.deepEqual(await bounds(baba.locator("#source")), inspectorBox)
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
    await switchView.click({button:"right"})
    await page.getByRole("menuitem",{name:"Edit pin"}).waitFor()
    await page.keyboard.press("Escape")
    assert.deepEqual(await bounds(baba.locator("#source")), inspectorBox)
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
    await stack.getByRole("link").first().click({button:"right"})
    await page.getByRole("menuitem", { name: "Copy link" }).click()
    assert.equal(await page.locator("body").getAttribute("data-copied"),origin+"/")
    assert.match(page.url(), /promptware.*line=2/)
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
    await switchView.click({button:"right"})
    await page.getByRole("menuitem",{name:"Pin view"}).waitFor()
    await page.keyboard.press("Escape")
    await page.reload()
    await baba.locator("#source button.active").waitFor()
    await editPin()
    await pinAction("Pin as new")
    await editor.getByLabel("View name").fill("Separate view")
    await pinAction("Pin view")
    await editor.waitFor({ state: "detached" })
    await page.locator("#switch").click()
    await globalApps.getByRole("button", { name: "Promptware" }).click()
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
    await switchView.click()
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
    {
      await openBaba("Repository pulse")
      await openView("Open issues")
      if (!process.env.LIVE_GITHUB) {
        await baba.locator("#list button").first().click()
        await page.waitForURL(/issue=7/)
        await baba.locator("#labels button").first().click()
        await page.waitForURL(/label=design/)
        await baba.locator("#filters button").first().click()
        await page.waitForURL((url) => !url.searchParams.has("label"))
      }
      await baba
        .locator("#categories")
        .getByRole("radio", { name: /Commits/ })
        .click()
      await page.waitForURL(/tab=commits/)
      await baba.locator("#chart .bar-value").first().waitFor()
      if (!process.env.LIVE_GITHUB) {
        await baba.locator("#chart button").last().click()
        await page.waitForURL((url) => url.searchParams.has("day"))
        await baba.locator("#filters button").first().click()
        await page.waitForURL((url) => !url.searchParams.has("day"))
      }
      if (!process.env.LIVE_GITHUB) {
        await baba.locator("#author").selectOption("Sam")
        await page.waitForURL(/author=Sam/)
        await baba.locator("#title").getByText("Adjust issue list").waitFor()
        await baba.locator("#author").selectOption("")
        await page.waitForURL((url) => !url.searchParams.has("author"))
      }
      await page.setViewportSize({ width: 390, height: 844 })
      await noOverflow()
      await page.setViewportSize({ width: 1280, height: 720 })
      if (!process.env.LIVE_GITHUB) {
        await baba.locator("#runs").click()
        await page.waitForURL(/deployment[?]commit=123456789ab/)
        await baba.locator("#commit").click()
        await page.waitForURL(/tab=commits&commit=123456789ab/)
        await baba.locator("#title").getByText("Publish updated documentation").waitFor()
      }
      const repoDocument = await baba.locator("html").elementHandle()
      await baba.locator("#deploy").click()
      await baba.locator("#jobs details").first().waitFor()
      const inactive = page.frameLocator("iframe[hidden][title='Repository pulse']")
      await inactive.locator("body").waitFor({ state: "attached" })
      const inactiveResult = await inactive.locator("body").evaluate(async () => {
        const sdk = window.voss
        return Promise.all(
          [sdk.frame.update({ issue: "bad" }), sdk.host.read("runs")].map((p) =>
            p.then(
              () => "allowed",
              (error: Error) => error.message
            )
          )
        )
      })
      assert.deepEqual(inactiveResult, ["Inactive baba", "Inactive baba"])
      assert(!page.url().includes("bad"))
      await switchView.hover()
      const previous = stack.getByRole("link", {name:/Repository pulse/})
      assert.match((await previous.getAttribute("href"))!, /\/github\?/)
      const repositoryAvatar = await avatar(previous)
      assert.notDeepEqual(repositoryAvatar, deploymentAvatar)
      await previous.click()
      await page.waitForURL(/github[?]/)
      await baba.locator("#chart .bar-value").first().waitFor()
      assert.deepEqual(await avatar(switchView), repositoryAvatar)
      assert(await repoDocument.evaluate((e) => e.isConnected))
      await page.goBack()
      await page.waitForURL(/deployment$/)
      // A retained document already has rows before Chrome presents its surface again.
      // Let the reactivated frame paint before sending input across the frame boundary.
      await baba.locator("#jobs details").first().waitFor()
      await baba.locator("#pin").evaluate(async (button) => {
        await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
        const box = button.getBoundingClientRect()
        if (!button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)))
          throw Error("Run controls are covered after returning to Deployment")
      })
      await page.locator('#switch[aria-label*="Latest release"]').waitFor()
      assert.deepEqual(await avatar(switchView), deploymentAvatar)
      await baba.locator("#pin").click()
      await page.waitForURL((url) => url.searchParams.has("run"))
      await page.getByRole("button", { name: /Switch view.*#\d+/ }).waitFor()
      await editPin()
      await page
        .locator("#pin-dialog")
        .getByText(/Release #\d+/)
        .waitFor()
      await page.locator("#cancel").click()
      await editor.waitFor({ state: "detached" })
      await page.locator("body:not([data-scroll-locked])").waitFor()
      await baba.getByText("Follow latest", { exact: true }).click()
      await page.waitForURL((url) => !url.searchParams.has("run"))
      await baba.locator("#jobs details").first().waitFor()
      const split = await bounds(baba.locator("#run"))
      const list = await bounds(baba.locator("#runs"))
      await baba.locator("#jobs summary").first().click()
      assert.deepEqual(await bounds(baba.locator("#run")), split)
      await baba.locator("#stageFile").click()
      await baba.locator('#workflow[data-state="open"]').waitFor()
      await baba.locator("#close").click()
      await baba.locator("#workflow").waitFor({ state: "detached" })
      assert.deepEqual(await bounds(baba.locator("#runs")), list)
      await baba.locator("#result").selectOption("cancelled")
      await page.waitForURL(/result=cancelled/)
      if (!process.env.LIVE_GITHUB) await baba.locator("#runs .empty").waitFor()
      assert.deepEqual(await bounds(baba.locator("#run")), split)
      assert.deepEqual(await bounds(baba.locator("#runs")), list)
      await page.setViewportSize({ width: 390, height: 844 })
      await noOverflow()
      const picker = baba.locator("#runPicker")
      const beforeFilter = await bounds(picker)
      const detailTop = (await bounds(baba.locator("#run")))[1]!
      assert(detailTop - beforeFilter[1]! - beforeFilter[3]! <= 16, "Run detail should follow the picker")
      await baba.locator("#result").selectOption("")
      await page.waitForURL((url) => !url.searchParams.has("result"))
      await baba.locator("#runPicker:enabled").waitFor()
      assert.deepEqual(await bounds(picker), beforeFilter)
      if (!process.env.LIVE_GITHUB) {
        await picker.selectOption("101")
        await page.waitForURL(/run=101/)
        await baba.locator("#title").getByText("Release build 1", { exact: true }).waitFor()
        assert.deepEqual(await bounds(picker), beforeFilter)
      }
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.goto(origin)
    }
    await apps.getByRole("link", { name: "Asombro" }).click()
    const secret = "temporary notebook phrase"
    const text = "disposable example idea"
    await baba.locator("#pass").fill(secret)
    await baba.locator("#again").fill(secret)
    await baba.locator("#enter").click()
    const tag = "disposable-idea-tag"
    await baba.locator("#title").fill("test")
    await baba.locator("#tags").fill(tag)
    await baba.locator("#stage").selectOption("Experiment")
    await baba.locator("#text").fill(text)
    await baba.locator("#text").press("Control+k")
    await stack.waitFor()
    await page.keyboard.press("Escape")
    await stack.waitFor({state:"detached"})
    assert.equal(await baba.locator("#text").inputValue(), text)
    await page.setViewportSize({ width: 390, height: 844 })
    const beforeSave = await bounds(baba.locator("#text"))
    const savedRequest = page.waitForRequest(r => r.method() === "POST" && r.postDataJSON()?.name === "asombro.notebook.save")
    await baba.locator("#save").click()
    await baba.getByText(/Local revision 1/).waitFor()
    assert.deepEqual(await bounds(baba.locator("#text")), beforeSave)
    await page.setViewportSize({ width: 1280, height: 720 })
    await baba
      .locator("#categories")
      .getByRole("radio", { name: /Experiment/ })
      .click()
    await baba.locator("#notes button").first().waitFor()
    await baba
      .locator("#categories")
      .getByRole("radio", { name: new RegExp(tag) })
      .click()
    await baba.locator("#search").fill(tag)
    await baba.locator("#notes button").first().waitFor()
    assert.equal(new URL(page.url()).search, "")
    await baba.locator("#text").fill("replacement")
    await baba.locator("#notes button").first().click({ button: "right" })
    await baba.getByRole("menuitem", { name: "Open idea" }).click()
    assert.equal(await baba.locator("#text").inputValue(), "replacement")
    await baba.locator("#new").click()
    assert.equal(await baba.locator("#text").inputValue(), "replacement")
    await baba.locator("#text").press("Control+s")
    await baba.getByText(/Local revision 2/).waitFor()
    await baba.locator("#lock").click()
    await baba.locator("#pass").fill("wrong phrase")
    await baba.locator("#enter").click()
    await baba.getByText(/Could not unlock/).waitFor()
    await baba.locator("#pass").fill(secret)
    await baba.locator("#enter").click()
    await baba.locator("#history").click()
    await baba.locator("#versions").selectOption("1")
    await baba.locator("#preview").click()
    await baba
      .locator("#previewLabel")
      .getByText(/Preview of revision 1/)
      .waitFor()
    assert.equal(await baba.locator("#text").inputValue(), text)
    assert(await baba.locator("#text").isDisabled())
    assert(await baba.locator("#save").isDisabled())
    await baba.locator("#restore").click()
    await baba.locator("#cancelRestore").click()
    await baba.locator("#exitPreview").click()
    assert.equal(await baba.locator("#text").inputValue(), "replacement")
    await baba.locator("#history").click()
    await baba.locator("#versions").selectOption("1")
    await baba.locator("#preview").click()
    await baba.locator("#restore").click()
    await baba.locator("#applyRestore").click()
    await baba.getByText(/Local revision 3/).waitFor()
    assert.equal(new URL(page.url()).search, "")
    const stale = await page.request.post(origin + "/_/api/run", {
      headers: { "X-Voss": "1" }, data: (await savedRequest).postDataJSON(),
    })
    assert.equal(stale.status(), 400)
    assert.match(await stale.text(), /revision_conflict/)
    const cli = (...args: string[]) => Bun.spawnSync(["./dist/voss", ...args], {
      env: { ...process.env, BABAVOSS_DATA: data, BABAVOSS_PORT: "0" },
    })
    assert.equal(cli("asombro", "notebook", "revision").stdout.toString().trim(), "3")
    assert.equal(cli("asombro", "notebook", "load").exitCode, 1)
    const result = cli("diagnostics", "history", "list", "--outcome", "revision_conflict")
    assert.equal(result.exitCode, 0)
    const conflict = JSON.parse(result.stdout.toString()).items[0]
    assert.equal(conflict.Operation, "asombro.notebook.save")
    assert.equal(conflict.Interface, "browser")
    for (const file of await readdir(data, { recursive: true, withFileTypes: true })) {
      if (!file.isFile()) continue
      const bytes = await readFile(join(file.parentPath, file.name))
      assert(!bytes.includes(text) && !bytes.includes(secret) && !bytes.includes(tag))
    }
    await page.emulateMedia({ colorScheme: "dark" })
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      await noOverflow()
    }
    const diagnostics = origin + "/" + basename(process.cwd()) + "/diagnostics"
    await page.goto(diagnostics + "?status=failed&id=" + conflict.ID)
    await baba.getByText("revision conflict", { exact: true }).waitFor()
    await baba.getByText(conflict.ID, { exact: true }).waitFor()
    await baba.getByRole("button", { name: /Same version and outcome/ }).click()
    await page.waitForURL(u => u.searchParams.get("version") === conflict.Version)
    await page.reload()
    await baba.getByText(conflict.ID, { exact: true }).waitFor()
    await baba.getByRole("button", { name: "Retention" }).click()
    await baba.getByRole("spinbutton").fill("250")
    await baba.getByRole("button", { name: "Reduce history" }).click()
    await baba.getByRole("dialog").waitFor({ state: "hidden" })
    assert.equal(JSON.parse(cli("diagnostics", "history", "list").stdout.toString()).limit, 250)
    await page.setViewportSize({width:390,height:844})
    await noOverflow()
    await page.setViewportSize({width:1280,height:720})
    await page.goto(origin)
    await finder.waitFor()
    await menu("Lock Voss")
    await access.waitFor()
    await tokenOption.click()
    await tokenInput.fill((await readFile(join(data, "voss.token"), "utf8")).trim())
    await page.getByRole("button", { name: "Connect with token" }).click()
    await apps.getByRole("button", { name: "Promptware" }).waitFor()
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
  await proc.exited
  await rm(data, { recursive: true, force: true })
}
