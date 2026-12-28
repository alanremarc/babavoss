// Browser smoke tests against an isolated player and a disposable notebook.
import { strict as assert } from "node:assert"
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright-core"
import { buildUI } from "./build-ui.ts"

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
  '<script src="/voss/sdk.js"></script><script type="module" src="assets/main.js"></script><body></body>'
)
await writeFile(join(fixture, "assets", "main.js"), 'await voss.ready; document.body.textContent = "Loaded module"')
// Exercise the exact starter as a separately installed baba without writing to the source directory.
const starter = join(data, "skills", "fixture", "babas", "starter")
const source = join(import.meta.dir, "../skills/baba-ui/assets/starter")
await mkdir(starter, { recursive: true })
for (const name of ["index.html", "views.json"]) await copyFile(join(source, name), join(starter, name))
await buildUI(join(source, "main.tsx"), join(starter, "assets/build"), "app")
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
const proc = Bun.spawn(["./dist/voss", "serve"], {
  env: { ...process.env, PATH: data + ":" + process.env.PATH, BABAVOSS_DATA: data, BABAVOSS_PORT: "0" },
  stdout: "pipe",
  stderr: "inherit",
})
try {
  const { value } = await proc.stdout.getReader().read()
  const origin = new TextDecoder().decode(value).split(" ")[1]!
  const browser = await chromium.launch({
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
      if (response.url().endsWith("/access") && response.status() === 403) return
      if (response.status() >= 400 && !(response.url().endsWith("/api/apps") && response.status() === 401))
        errors.push(String(response.status()) + " " + response.url())
    })
    const baba = page.frameLocator("iframe")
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
        const size = await frame.evaluate(async () => {
          await document.fonts.ready
          return [document.documentElement.scrollWidth, innerWidth] as const
        })
        assert(size[0] <= size[1], "Unexpected horizontal scrolling at " + size[1])
      }
    }
    await page.goto(origin)
    const access = page.getByRole("button", { name: "Request access" })
    await access.waitFor()
    assert(!(await Bun.file(join(data, "prompt")).exists()))
    const denied = page.waitForRequest((r) => r.url().endsWith("/access"))
    await access.click()
    const number = (await denied).headers()["x-voss-request"]
    assert(number && /^\d{6}$/.test(number))
    await page.getByText(/Access denied/).waitFor()
    assert((await readFile(join(data, "prompt"), "utf8")).includes(number))
    await writeFile(choice, "remember")
    await access.click()
    await page.getByText("module", { exact: true }).click()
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
          { key: "missing", reason: "Check missing document", url: "/b/personal/fixture/starter?item=deleted" },
        ],
      })
    })
    const attention = page.getByRole("button", { name: "Needs attention" })
    await attention.click()
    const signal = page.getByRole("button", { name: "Check missing document" })
    await signal.waitFor()
    await noOverflow()
    await page.keyboard.press("Escape")
    await signal.waitFor({ state: "detached" })
    await attention.click()
    await signal.click()
    await page.waitForURL("**/starter?item=deleted")
    await page.setViewportSize({ width: 1280, height: 720 })
    await baba.getByRole("button", { name: "All documents" }).click()
    await page.waitForURL("**/fixture/starter")
    await baba.getByRole("heading", { name: "Outline" }).waitFor()
    await baba.getByRole("button", { name: /Credits/ }).click()
    await page.waitForURL("**/starter?item=credits")
    await page.reload()
    await baba.getByRole("heading", { name: "Credits" }).waitFor()
    await page.goto(origin)
    const finder = page.getByRole("searchbox", { name: "Find a view" })
    await finder.waitFor()
    const apps = page.getByRole("region", { name: "Babas", exact: true })
    const openBaba = async (name: string) => apps.getByRole("button", { name, exact: true }).click()
    const openView = async (name: string) => page.getByRole("link", { name, exact: true }).click()
    assert.equal(await page.locator(".rail, #guide, #about").count(), 0)
    const searchBox = await bounds(finder)
    await finder.fill("Failed releases")
    const releaseView = page.getByRole("link", { name: "Failed releases", exact: true })
    assert.equal(await releaseView.getAttribute("href"), "/b/project/repository/deployment?result=failure")
    assert.deepEqual(await bounds(finder), searchBox)
    await finder.press("Enter")
    await page.waitForURL(/deployment[?]result=failure/)
    await page.locator("#label").getByText("Failed releases", { exact: true }).waitFor()
    await baba.locator("#result").waitFor()
    await page.setViewportSize({ width: 320, height: 740 })
    await noOverflow()
    assert((await bounds(page.locator("#label")))[2]! > 40)
    await page.setViewportSize({ width: 1280, height: 720 })
    assert.equal(await page.getByRole("button", { name: "Threads" }).count(), 0)
    await page.goto(origin)
    await openBaba("Promptware")
    await openView("Skills")
    await page.waitForURL(/promptware[?]type=SKILL.md/)
    await baba.locator("#files button").first().waitFor()
    assert.equal(await baba.locator("#type").inputValue(), "SKILL.md")
    await baba.locator("#outline").selectOption({ index: 1 })
    await page.waitForURL((url) => url.searchParams.has("line"))
    await baba.locator("#source button.active").waitFor()
    await baba.locator("#files").getByRole("button", { name: "skills/baba-ui/SKILL.md" }).click()
    await page.waitForURL((url) => url.searchParams.get("file") === "skills/baba-ui/SKILL.md")
    await baba.locator("#related").selectOption("skills/baba-ui/references/conventions.md")
    await page.waitForURL((url) => url.searchParams.get("file") === "skills/baba-ui/references/conventions.md")
    assert.equal(new URL(page.url()).searchParams.has("type"), false)
    await baba.locator("#related").selectOption("skills/baba-ui/SKILL.md")
    await page.waitForURL((url) => url.searchParams.get("file") === "skills/baba-ui/SKILL.md")
    await page.locator("#switch").click()
    await openBaba("Promptware")
    await page.locator("#switcher").getByRole("link", { name: "References", exact: true }).waitFor()
    await page.keyboard.press("Escape")
    await apps.waitFor()
    await page.keyboard.press("Escape")
    await page.locator("#switcher").waitFor({ state: "detached" })
    await page.waitForFunction(() => getComputedStyle(document.body).pointerEvents !== "none")
    await page.goto(origin)
    await finder.fill("All files")
    await finder.press("ArrowDown")
    await finder.press("ArrowUp")
    await finder.press("Enter")
    await baba.locator("#files button").first().waitFor()
    assert(await baba.locator("body").evaluate(() => document.fonts.check('13px "Inter Variable"')))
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
    await baba.getByRole("button", { name: "AGENTS.md", exact: true }).click()
    await baba.locator("#source button").nth(1).click()
    await page.waitForURL(/line=2/)
    await page.goBack()
    await page.waitForURL((url) => !url.searchParams.has("line"))
    await page.goForward()
    await page.waitForURL(/line=2/)
    const star = page.locator("#pin")
    const editor = page.locator("#pin-dialog")
    const pinAction = async (name: string) => editor.getByRole("button", { name, exact: true }).click()
    await star.click()
    await editor.getByLabel("View name").fill("Rule under review")
    await pinAction("Pin view")
    await editor.waitFor({ state: "detached" })
    await page.locator('#pin[aria-pressed="true"]').waitFor()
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
    await page.getByRole("button", { name: "Copy link" }).click()
    await page.getByText("Link copied", { exact: true }).waitFor()
    const copied = await page.locator("body").getAttribute("data-copied")
    assert.equal(copied, page.url())
    assert(copied)
    await page.goto(origin)
    await finder.waitFor()
    const pins = page.getByRole("region", { name: "Pinned", exact: true })
    await pins.getByRole("button", { name: "Options for Rule under review" }).click()
    await page.getByRole("button", { name: "Refresh", exact: true }).click()
    await page.getByText(/AGENTS.md · 2 · blank line/).waitFor()
    await page.keyboard.press("Escape")
    await openView("Rule under review")
    await page.locator("#label").getByText("Rule under review", { exact: true }).waitFor()
    await baba.locator("#source button.active").waitFor()
    assert.equal(page.url(), copied)
    await page.reload()
    await baba.locator("#source button.active").waitFor()
    assert.equal(new URL(page.url()).searchParams.get("line"), "2")
    await baba.locator("#source button").nth(2).click()
    await page.waitForURL(/line=3/)
    await page.locator('#pin[aria-pressed="false"]').waitFor()
    await page.reload()
    await baba.locator("#source button.active").waitFor()
    await star.click()
    await pinAction("Pin as new")
    await editor.getByLabel("View name").fill("Separate view")
    await pinAction("Pin view")
    await editor.waitFor({ state: "detached" })
    await page.locator("#switch").click()
    assert.equal(
      await pins.getByRole("link", { name: "Rule under review" }).getAttribute("href"),
      new URL(copied).pathname + new URL(copied).search
    )
    await pins.getByRole("link", { name: "Separate view" }).waitFor()
    await pins.getByRole("button", { name: "Options for Rule under review" }).click()
    await page.getByText(/AGENTS.md · 2 · blank line/).waitFor()
    await page.keyboard.press("Escape")
    await page.getByRole("dialog", { name: "Pin options" }).waitFor({ state: "detached" })
    await finder.waitFor()
    await page.keyboard.press("Escape")
    await page.locator("#switcher").waitFor({ state: "detached" })
    await page.waitForFunction(() => getComputedStyle(document.body).pointerEvents !== "none")
    await baba.locator("#source button").nth(3).click()
    await page.waitForURL(/line=4/)
    await star.click()
    await pinAction("Update pin")
    await editor.waitFor({ state: "detached" })
    await page.locator("#label").getByText("Separate view").waitFor()
    await star.click()
    await editor.getByLabel("View name").fill("Revised view")
    await pinAction("Rename")
    await page.locator("#label").getByText("Revised view").waitFor()
    await page.goto(origin)
    assert.match((await pins.getByRole("link", { name: "Revised view" }).getAttribute("href"))!, /line=4/)
    await pins.getByRole("button", { name: "Options for Revised view" }).click()
    await page.getByRole("button", { name: "Unpin", exact: true }).click()
    await pins.getByRole("link", { name: "Revised view" }).waitFor({ state: "detached" })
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
      await baba.locator("#deploy").click()
      await baba.locator("#jobs details").first().waitFor()
      await page.locator("#label").getByText("Latest release", { exact: true }).waitFor()
      await baba.locator("#pin").click()
      await page.waitForURL((url) => url.searchParams.has("run"))
      await page.locator("#label").getByText(/#\d+/).waitFor()
      await star.click()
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
    await finder.fill("Promptware")
    await finder.press("Escape")
    assert.equal(await finder.inputValue(), "")
    await finder.press("Escape")
    await page.locator("#switcher").waitFor({ state: "detached" })
    await page.waitForFunction(() => getComputedStyle(document.body).pointerEvents !== "none")
    assert.equal(await baba.locator("#text").inputValue(), text)
    await page.setViewportSize({ width: 390, height: 844 })
    const beforeSave = await bounds(baba.locator("#text"))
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
    await page.locator("#lock").click()
    await access.waitFor()
    await page.locator("#fallback summary").click()
    await page.locator("#token").fill((await readFile(join(data, "voss.token"), "utf8")).trim())
    await page.getByText("Connect with token").click()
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
