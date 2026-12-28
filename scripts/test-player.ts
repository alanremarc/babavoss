// Browser smoke tests against an isolated player and a disposable notebook.
import { strict as assert } from "node:assert"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright-core"

const data = await mkdtemp(join(tmpdir(), "voss-browser-"))
const t3 = join(data, "t3")
await writeFile(
  t3,
  `#!/bin/sh
case "$2" in
list) echo '[{"threadId":"example","title":"Review","status":"completed"}]' ;;
start|send) cat > "$BABAVOSS_DATA/message"; echo '{"threadId":"example"}' ;;
*) exit 1 ;;
esac
`,
  { mode: 0o700 }
)
const fixture = join(data, "skills", "fixture", "babas", "module")
await mkdir(join(fixture, "assets"), { recursive: true })
await writeFile(
  join(fixture, "index.html"),
  '<script src="/voss/sdk.js"></script><script type="module" src="assets/main.js"></script><body></body>'
)
await writeFile(join(fixture, "assets", "main.js"), 'await voss.ready; document.body.textContent = "Loaded module"')
const proc = Bun.spawn(["./dist/voss", "serve"], {
  env: { ...process.env, PATH: data + ":" + process.env.PATH, BABAVOSS_DATA: data, BABAVOSS_PORT: "0" },
  stdout: "pipe",
  stderr: "inherit",
})
try {
  const { value } = await proc.stdout.getReader().read()
  const origin = new TextDecoder().decode(value).split(" ")[1]!
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || Bun.which("google-chrome-stable") || Bun.which("google-chrome") || undefined,
  })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(15000)
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    page.on("response", (response) => {
      if (response.status() >= 400 && !(response.url().endsWith("/api/apps") && response.status() === 401))
        errors.push(String(response.status()) + " " + response.url())
    })
    const baba = page.frameLocator("iframe")
    await page.goto(origin)
    await page.locator("#token").fill((await readFile(join(data, "voss.token"), "utf8")).trim())
    await page.getByText("Sign in").click()
    await page.getByText("module", { exact: true }).click()
    await baba.getByText("Loaded module").waitFor()
    await page.goto(origin)
    await page.getByText("Promptware", { exact: true }).click()
    await baba.locator("#files button").first().waitFor()
    await baba.getByRole("button", { name: "AGENTS.md", exact: true }).click()
    await baba.locator("#source button").nth(1).click()
    await page.waitForURL(/line=2/)
    await page.goBack()
    await page.waitForURL((url) => !url.searchParams.has("line"))
    await page.goForward()
    await page.waitForURL(/line=2/)
    await page.locator("#save").click()
    await page.locator("#name").fill("Rule under review")
    await page.locator("#group").fill("Writing")
    await page.locator("#bookmark .primary").click()
    await page.locator("#ask").click()
    await page.locator("[aria-label=Question]").fill("Check this rule")
    await page.locator("[aria-label=Destination]").selectOption("example")
    await page.getByText("Link without sending").click()
    await page.getByText(/No message sent/).waitFor()
    assert(!(await Bun.file(join(data, "message")).exists()))
    await page.getByText("Send to T3").click()
    await page.getByText("Sent to T3").waitFor()
    assert.match(await readFile(join(data, "message"), "utf8"), /Check this rule[\s\S]*line=2/)
    await page.goto(origin)
    await page.getByText("Refresh", { exact: true }).click()
    await page.getByText(/AGENTS.md · 2 · blank line/).waitFor()
    await page.getByText("Rule under review", { exact: true }).click()
    await baba.locator("#source button.active").waitFor()
    await page.locator("#ask").click()
    await page.getByText(/Linked · Review/).waitFor()
    await page.locator("[aria-label=Question]").fill("Second question")
    await page.getByText("Send to T3").click()
    await page.getByText("Sent to T3").waitFor()
    assert.match(await readFile(join(data, "message"), "utf8"), /Second question/)
    await page.goto(origin)
    if (process.env.LIVE_GITHUB) {
      await page.getByText("Repository pulse", { exact: true }).click()
      await baba.locator("#chart div").first().waitFor()
      await baba.locator("#deploy").click()
      await baba.locator("#jobs details").first().waitFor()
      await page.goto(origin)
    }
    await page.getByText("Asombro", { exact: true }).click()
    const secret = "temporary notebook phrase"
    const text = "disposable example idea"
    await baba.locator("#pass").fill(secret)
    await baba.locator("#again").fill(secret)
    await baba.locator("#enter").click()
    await baba.locator("#title").fill("test")
    await baba.locator("#text").fill(text)
    await baba.locator("#save").click()
    await baba.getByText(/Local revision 1/).waitFor()
    await baba.locator("#text").fill("replacement")
    await baba.locator("#save").click()
    await baba.getByText(/Local revision 2/).waitFor()
    await baba.locator("#lock").click()
    await baba.locator("#pass").fill("wrong phrase")
    await baba.locator("#enter").click()
    await baba.getByText(/Could not unlock/).waitFor()
    await baba.locator("#pass").fill(secret)
    await baba.locator("#enter").click()
    await baba.locator("summary").click()
    await baba.locator("#versions").selectOption("1")
    await baba.locator("#preview").click()
    await baba.getByText(/Preview of revision 1/).waitFor()
    assert.equal(await baba.locator("#text").inputValue(), text)
    await baba.locator("#save").click()
    await baba.getByText(/Local revision 3/).waitFor()
    assert.equal(new URL(page.url()).search, "")
    for (const file of await readdir(data, { recursive: true, withFileTypes: true })) {
      if (!file.isFile()) continue
      const bytes = await readFile(join(file.parentPath, file.name))
      assert(!bytes.includes(text) && !bytes.includes(secret))
    }
    await page.locator("#lock").click()
    await page.locator("#token").waitFor()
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
