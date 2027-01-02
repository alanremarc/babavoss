// Verify live composition and the lifetime of a framed baba in an isolated project.
import { strict as assert } from "node:assert"
import { cp, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Page } from "playwright-core"
import {
  agenda,
  artifact,
  baba as embed,
  collection,
  deck,
  diagram,
  face,
  group,
  metric,
  source as reading,
  text,
  timeline,
  viewport,
} from "../skills/voss-face/face.ts"

async function fits(page: Page) {
  await page.waitForFunction(() => {
    const root = document.documentElement
    const grid = document.querySelector<HTMLElement>(".face-board>.face-grid")
    const cells = [...document.querySelectorAll<HTMLElement>(".face-tile")].filter((t) => t.checkVisibility())
    return (
      grid &&
      cells.length &&
      root.scrollHeight === innerHeight &&
      root.scrollWidth === innerWidth &&
      cells.every((cell) => {
        const parent = cell.parentElement!.getBoundingClientRect()
        const r = cell.getBoundingClientRect()
        return (
          r.width > 0 &&
          r.height > 0 &&
          r.left >= parent.left &&
          r.top >= parent.top &&
          r.right <= parent.right + 0.5 &&
          r.bottom <= parent.bottom + 0.5
        )
      })
    )
  })
  assert.deepEqual(
    await page.locator(".face-board, .face-board *").evaluateAll((nodes) =>
      nodes
        .filter((el) => {
          const style = getComputedStyle(el)
          return (
            el.checkVisibility() &&
            ((el.scrollHeight > el.clientHeight && /scroll|auto/.test(style.overflowY)) ||
              (el.scrollWidth > el.clientWidth && /scroll|auto/.test(style.overflowX)))
          )
        })
        .map((el) => el.className)
    ),
    []
  )
}

/** The tiles reach the bottom of the screen, and a list is not cut while the page has free space. */
async function fills(page: Page) {
  await fits(page)
  // A resize reaches the grid a frame later, so wait for the layout to settle.
  await page.waitForFunction(() => {
    const board = document.querySelector(".face-board")!
    const edges = [...board.querySelectorAll(":scope > .face-grid > :is(.face-tile, .face-pager)")]
      .filter((el) => el.checkVisibility())
      .map((el) => el.getBoundingClientRect().bottom)
    return Math.abs(board.getBoundingClientRect().bottom - Math.max(...edges)) < 1.5
  })
}

export async function testFace(page: Page, origin: string, films: string) {
  // Install the renderer while the project is open. Follow a thread through a reflow and a new publication.
  await cp("skills/voss-face/babas/face", join(films, ".local/babas/face"), { recursive: true })
  const board = face("conversation", films)
  const kept = deck(
    "history",
    [embed("document", "/personal/column?project=atlas&document=credits"), text("idea", "An earlier thought")],
    { life: "keep" }
  )
  board.compose(kept, reading("count"))
  await page.goto(origin + "/studio-18/face?thread=conversation")
  const child = page.frameLocator('iframe[title="document"]')
  await child.getByRole("button", { name: "Back to Atlas" }).click()
  const outline = child.getByRole("button", { name: /Outline/ })
  await outline.waitFor()
  assert.equal(await child.getByRole("navigation", { name: "Open babas" }).count(), 0)
  await page.getByRole("button", { name: "Focus document" }).click()
  await page.waitForURL("**/face?thread=conversation&focus=document")
  await page.setViewportSize({ width: 390, height: 800 })
  board.compose(reading("count"))
  board.publish(metric("count", 42, { detail: "Steps remaining" }))
  await page.getByText("Rev. 02").waitFor()
  await page.getByRole("button", { name: "Return to canvas" }).click()
  await page.getByText("Steps remaining").waitFor()
  await outline.waitFor()
  await page.getByRole("radio", { name: "idea" }).click()
  await page.reload()
  await page.getByText("An earlier thought").waitFor()
  assert.equal(await page.locator("iframe").count(), 0, "an unopened tab should not start a baba")
  await page.getByRole("radio", { name: "document" }).click()
  await outline.waitFor()
  assert.equal(
    await page.evaluate(() => JSON.parse(sessionStorage.getItem("voss.open")!).current),
    "/studio-18/face?thread=conversation"
  )
  await page.goto(origin + "/studio-18/face?thread=absent")
  await page.getByText("No expression for this thread yet.").waitFor()
  const many = face("absent", films)
  many.compose(
    "Review",
    collection(
      "checks",
      Array.from({ length: 26 }, (_, i) => ({ label: "Check " + (i + 1), state: "success" })),
      { minHeight: 390 }
    ),
    group("facts", [viewport("size"), metric("count", 26)], { minHeight: 310 }),
    artifact("code", "wrap".repeat(900), { minHeight: 430 })
  )
  await page.getByRole("heading", { name: "Review", exact: true }).waitFor()
  await page.setViewportSize({ width: 320, height: 568 })
  const action = (name: string) => page.getByRole("button", { name, exact: true })
  await action("Next page of checks").waitFor()
  await fits(page)
  const first = page.getByText("Check 1", { exact: true })
  await action("Next page of checks").click()
  await page.waitForFunction(() => document.querySelector(".face-flow")!.getBoundingClientRect().left < 0)
  await action("Previous page of checks").click()
  assert((await first.boundingBox())!.x >= 0)
  await action("Next page of canvas").click()
  await action("Focus size").click()
  await action("Return to canvas").click()
  await action("Focus size").waitFor()
  await action("Next page of canvas").click()
  await action("Next page of code").click()
  await fits(page)
  for (const [width, height] of [
    [390, 800],
    [400, 844],
    [844, 390],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height })
    await action("Focus code").waitFor()
    await fills(page)
  }
  // Type keeps its size on a large screen, and no widget pages while there is room.
  const few = [{ label: "One" }, { label: "Two", detail: "With a reason that runs on for a while. ".repeat(4) }]
  many.compose(timeline("steps", few, { rail: true, current: 1 }), collection("few", few), collection("last", few))
  const one = page.getByRole("region", { name: "few" }).getByText("One")
  await one.waitFor()
  for (const [width, height] of [
    [1280, 800],
    [720, 900],
    [400, 844],
  ] as const) {
    await page.setViewportSize({ width, height })
    await fills(page)
    await page.waitForFunction(() => !document.querySelector(".face-pages > .face-pager"))
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  assert.equal(await one.evaluate((el) => getComputedStyle(el).fontSize), "13px")
  const rows = Array.from({ length: 18 }, (_, i) => ({ label: "Milestone " + i }))
  const route = (current: number) => timeline("route", rows, { rail: true, current })
  many.compose(
    route(12),
    text("first", "First item", { minHeight: 800, span: 4 }),
    text("second", "Second item", { minHeight: 800, span: 4 })
  )
  const present = page.locator('.face-timeline [aria-current="step"]')
  const atPresent = async (label: string) => {
    await present.getByText(label, { exact: true }).waitFor()
    await page.waitForFunction(() => {
      const step = document.querySelector('.face-timeline [aria-current="step"]')!
      const bounds = step.closest(".face-window")!.getBoundingClientRect()
      const rect = step.getBoundingClientRect()
      return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 && rect.bottom <= bounds.bottom + 1
    })
    await fits(page)
  }
  await page.setViewportSize({ width: 844, height: 390 })
  await atPresent("Milestone 12")
  assert.equal(await page.locator(".face-timeline [data-phase=future]").count(), 5)
  await action("Next page of canvas").click()
  await page.getByText("Second item").waitFor()
  await atPresent("Milestone 12")
  many.update("route", route(2))
  await atPresent("Milestone 2")
  await page.setViewportSize({ width: 320, height: 568 })
  await present.waitFor({ state: "hidden" })
  await action("Previous page of canvas").click()
  await action("Previous page of canvas").click()
  await atPresent("Milestone 2")
  await action("Focus route").click()
  await action("Return to canvas").click()
  await atPresent("Milestone 2")

  await testState(page, origin, films)
}

/** An agenda, a diagram and a window read the folder of the thread, and follow it without a new composition. */
export async function testState(page: Page, origin: string, films: string) {
  const window = join(films, ".local/babas/found")
  await mkdir(window, { recursive: true })
  await writeFile(join(window, "baba.json"), `{"thread":"state"}`)
  await writeFile(
    join(window, "main.tsx"),
    `import { Text, mount, useResource, voss } from "voss"
function Found() {
  const { data } = useResource(() => voss.state("found"), "found")
  return <Text>{data ? "Found " + (data as string[]).join() : "Nothing yet"}</Text>
}
mount(<Found />)`
  )
  const here = face("state", films)
  const phase = (id: string) => ({
    id,
    label: "Phase " + id,
    steps: [{ id: id + "1", label: "Step " + id, detail: "Why " + id }],
  })
  here.publish(agenda("plan", [phase("a"), phase("b"), { id: "c", label: "Last" }]))
  here.publish(diagram("map", "flowchart LR\n" + "abcdefgh".split("").join(" --> ") + "\n a:::now"))
  here.compose(reading("plan", { rail: true }), reading("map"), embed("found", "/studio-18/found"))
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(origin + "/studio-18/face?thread=state")
  const found = page.frameLocator('iframe[title="found"]')
  await found.getByText("Nothing yet").waitFor()
  here.keep("found", ["one"])
  await found.getByText("Found one").waitFor()
  await page.getByText("0 of 3").waitFor()
  assert.equal(await page.getByText("Step a").count(), 0, "only the phase at work opens")
  here.steps("plan", { a1: "done", b1: "now" })
  await page.getByText("1 of 3").waitFor()
  await page.getByText("Why b").waitFor()
  assert.equal(await page.getByText("Step a").count(), 0)
  await page.getByRole("button", { name: "Focus plan" }).click()
  await page.getByText("Why a").waitFor()
  await page.getByRole("button", { name: "Return to canvas" }).click()
  await fills(page)
  // A flowchart runs along the longer side of its place.
  const drawn = page.getByRole("img", { name: "map" })
  const runs = (way: "across" | "down") =>
    page.waitForFunction((way) => {
      const box = document.querySelector<SVGSVGElement>(".face-diagram [role=img] svg")?.viewBox.baseVal
      return box && (box.width > box.height ? "across" : "down") === way
    }, way)
  here.compose(reading("map"))
  await page.setViewportSize({ width: 1280, height: 420 })
  await runs("across")
  await drawn.locator("svg .now").waitFor()
  // The face never scrolls, so the wheel goes into the diagram.
  await drawn.hover()
  await page.mouse.wheel(0, -400)
  await page.waitForFunction(() =>
    /scale\((?!1\))/.test(document.querySelector<HTMLElement>(".face-diagram [role=img]")!.style.transform)
  )
  await page.setViewportSize({ width: 320, height: 800 })
  await runs("down")
  await fits(page)
  here.publish(diagram("map", "flowchart LR\n a --> --> b"))
  await page.getByRole("alert").getByText("This diagram has a mistake").waitFor()
}
