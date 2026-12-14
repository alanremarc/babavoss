// A page ties a control to the action it offers with `act`: one call gives the control its handler and its mark, and
// the mark names the route, the handle and the arguments, so rows that call one route are told apart.
import { afterEach, describe, expect, it } from "bun:test"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readMark } from "../../framework/ui/act.ts"
import { TabProvider, useTab } from "../../framework/ui/tab.tsx"

const saved = globalThis.fetch

afterEach(() => {
  globalThis.fetch = saved
})

/** The tab /tabs/3 of a surface, drawn once, with what `draw` makes of its context. */
const drawn = (draw: (tab: ReturnType<typeof useTab>) => ReactNode) => {
  const Page = () => <>{draw(useTab())}</>

  return renderToStaticMarkup(
    <TabProvider address="/tabs/3" surface="files" route="/" active navigate={() => {}}>
      <Page />
    </TabProvider>,
  )
}

/** The marks in a page's markup, read back. */
const marksIn = (html: string) => [...html.matchAll(/data-baba-act="([^"]*)"/g)].map((m) => readMark(m[1]!.replaceAll("&quot;", '"')))

describe("act", () => {
  it("marks a control with its route, handle and arguments", () => {
    const html = drawn(({ act }) => <button {...act("/", "open", { path: "src/a.ts" })}>a.ts</button>)

    expect(marksIn(html)).toEqual([{ route: "/", handle: "open", args: { path: "src/a.ts" } }])
  })

  it("tells apart two rows that call one route with different arguments", () => {
    const html = drawn(({ act }) => (
      <>
        <button {...act("/", "open", { path: "a.ts" })}>a</button>
        <button {...act("/", "open", { path: "b.ts" })}>b</button>
      </>
    ))
    const [a, b] = marksIn(html)

    expect(a?.args).toEqual({ path: "a.ts" })
    expect(b?.args).toEqual({ path: "b.ts" })
  })

  it("gives the same arguments one mark, whatever their order", () => {
    let marks: string[] = []

    drawn(({ act }) => {
      marks = [act("/b", "move", { id: "w1", x: 1, at: { y: 2, x: 1 } }), act("/b", "move", { at: { x: 1, y: 2 }, x: 1, id: "w1" })].map((a) => a["data-baba-act"])

      return null
    })

    expect(marks[0]).toBe(marks[1]!)
  })

  it("marks an action with no arguments with empty ones", () => {
    let mark = ""

    drawn(({ act }) => {
      mark = act("/", "refresh")["data-baba-act"]

      return null
    })

    expect(readMark(mark)).toEqual({ route: "/", handle: "refresh", args: {} })
  })

  it("calls the action it marks, below the tab, and answers as call does", async () => {
    const posted: { url: string; body: unknown }[] = []

    globalThis.fetch = (async (url: string, init: RequestInit) => {
      posted.push({ url, body: JSON.parse(String(init.body)) })

      return Response.json({ outcome: "written", view: { ok: true } })
    }) as unknown as typeof fetch

    let click: (() => Promise<unknown>) | undefined

    drawn(({ act }) => {
      click = act("/", "open", { path: "a.ts" }).onClick

      return null
    })

    expect(await click!()).toEqual({ outcome: "written", view: { ok: true } })
    expect(posted).toEqual([{ url: "/tabs/3", body: { handle: "open", args: { path: "a.ts" } } }])
  })

  it("reads no action from a mark that names none", () => {
    for (const mark of ["", "/ open", '["/"]', '["/", "open", []]', "[1, \"open\", {}]"]) expect(readMark(mark)).toBeNull()
  })
})
