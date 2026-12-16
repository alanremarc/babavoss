// The headless control: present only while the view offers its handle, carrying what the handle says, and calling it.
import { afterEach, expect, it } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { handle, type Args } from "../../core/baba/view.ts"
import { useHandle, type Control } from "../../ui/handle.ts"
import { liveCache } from "../../ui/live.ts"
import { ChangesContext, TabProvider } from "../../ui/tab.tsx"

const view = {
  title: "Notes",
  add: handle("add", "Add a note", {}, { text: { type: "string", kind: "line" } }),
  notes: [
    { n: 1, remove: handle("remove", "Remove note 1", { n: 1 }) },
    { n: 2, remove: handle("remove", "Remove note 2", { n: 2 }) },
  ],
}

/** The controls a page bound, as its first frame has them, drawn from a tab whose `/` is `served`. */
function bound(asks: [string, Args?][], served: unknown = view): (Control | undefined)[] {
  const cache = liveCache(async () => served)
  const out: (Control | undefined)[] = []
  const Probe = () => {
    for (const [name, args] of asks) out.push(useHandle(name, args ? { args } : {}))

    return null
  }

  cache.seed("/", served)
  renderToStaticMarkup(
    <ChangesContext.Provider value={{ subscribe: () => () => {}, connected: () => true, cacheOf: () => cache }}>
      <TabProvider address="/notes" baba="notes" route="/" active navigate={() => {}}>
        <Probe />
      </TabProvider>
    </ChangesContext.Provider>
  )

  return out
}

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

it("is present while the view offers the handle, with its description, fixed args and open inputs; absent otherwise", () => {
  const [add, second, missing] = bound([["add"], ["remove", { n: 2 }], ["clear"]])

  expect(add).toMatchObject({ name: "add", description: "Add a note", args: {}, open: { text: { type: "string", kind: "line" } }, pending: false })
  expect(add?.refused).toBeUndefined()
  expect(second).toMatchObject({ description: "Remove note 2", args: { n: 2 } })
  expect(missing).toBeUndefined()
  expect(bound([["add"]], { title: "Notes" })).toEqual([undefined])
})

it("calls its handle at its path with the fixed args and the input, and gives back the answer, a refusal with its reason", async () => {
  const sent: { url: string; body: unknown }[] = []

  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) })

    return new Response(JSON.stringify({ outcome: "refused", reason: "note 2 is gone" }), { status: 409 })
  }) as typeof fetch

  const [second] = bound([["remove", { n: 2 }]])
  const answer = await second!.call({}, { quiet: true })

  expect(sent).toEqual([{ url: "/notes", body: { handle: "remove", args: { n: 2 } } }])
  expect(answer).toEqual({ outcome: "refused", reason: "note 2 is gone" })
})
