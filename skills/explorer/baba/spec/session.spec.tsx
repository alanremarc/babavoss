// A browser tab's own state and how it follows the agent: what it keeps is read back under its own key alone, a tab
// that loads follows nothing, and once the agent points again the tab takes its filter, unfolds and goes to its file.
import { afterEach, beforeEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { decoded } from "../ui/routes.ts"
import { followed, kept, read, useOwn } from "../ui/session.ts"

const store = new Map<string, string>()
const was = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage")

beforeEach(() => {
  store.clear()
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) },
  })
})

afterEach(() => {
  if (was) Object.defineProperty(globalThis, "sessionStorage", was)
  else delete (globalThis as { sessionStorage?: unknown }).sessionStorage
})

/** What `useOwn` holds on a tab's first frame. */
const first = <T,>(key: string, init: T) => {
  let seen: T | undefined
  const Probe = () => {
    seen = useOwn(key, init)[0]

    return null
  }

  renderToStaticMarkup(<Probe />)

  return seen
}

test("what a tab keeps is read back under its own key, and nothing kept, or kept unreadably, reads as the start", () => {
  expect(kept("explorer:/a:folds", ["src"], (folds: string[]) => [...folds, "src/core"])).toEqual(["src", "src/core"])
  expect(kept("explorer:/a:query", "", "clock")).toBe("clock")
  expect(read<string[]>("explorer:/a:folds", [])).toEqual(["src", "src/core"])
  expect(first<string[]>("explorer:/a:folds", [])).toEqual(["src", "src/core"])
  expect(first<string[]>("explorer:/b:folds", [])).toEqual([])
  expect(first("explorer:/a:query", "")).toBe("clock")

  store.set("explorer:/a:hidden", "{not json")
  expect(first("explorer:/a:hidden", false)).toBe(false)
})

test("a tab that loads only notes the count, and follows nothing until the agent points again", () => {
  expect(followed({ n: 4, at: "/open/src/core/clock.ts", path: "src/core/clock.ts" }, undefined, undefined)).toEqual({ seen: 4 })
  expect(followed(undefined, undefined, undefined)).toEqual({ seen: 0 })
  expect(followed({ n: 4, at: "/open/src/core/clock.ts", path: "src/core/clock.ts" }, 4, "docs/notes.md")).toEqual({ seen: 4 })
})

test("once the agent points again, the tab goes to its file and unfolds to it, unfolds a directory, or takes its filter", () => {
  expect(followed({ n: 5, at: "/open/src/core/clock.ts", path: "src/core/clock.ts" }, 4, "docs/notes.md")).toEqual({ seen: 5, unfold: ["src", "src/core"], go: "/open/src/core/clock.ts" })
  expect(followed({ n: 5, at: "/open/src/core/clock.ts", path: "src/core/clock.ts" }, 4, "src/core/clock.ts")).toEqual({ seen: 5, unfold: ["src", "src/core"] })
  expect(followed({ n: 6, path: "src/core", dir: true }, 5, undefined)).toEqual({ seen: 6, unfold: ["src", "src/core"] })
  expect(followed({ n: 7, query: "notes" }, 6, undefined)).toEqual({ seen: 7, query: "notes" })
  expect(followed({ n: 8, query: "" }, 7, undefined)).toEqual({ seen: 8, query: "" })
})

test("a file whose name holds an escape goes to its own route, which reads back as its path", () => {
  for (const path of ["pct%20x/100%.ts", "docs/a b.md", "notes/café.md", "50%.md"]) {
    const { go } = followed({ n: 2, at: `/open/${path}`, path }, 1, undefined)

    expect(decoded(go!.split("/").filter(Boolean).slice(1))).toBe(path)
  }
})
