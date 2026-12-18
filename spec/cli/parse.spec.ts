// Unit specs for baba CLI argument parsing, payload parsing, and -e batch expressions

import { describe, expect, it } from "bun:test"
import { parseCliArgs, parsePayloadTokens, tokenizeExpression } from "../../src/cli/parse.ts"

describe("baba CLI parser", () => {
  it("tokenizes quoted expressions and parses k=v or JSON payloads", () => {
    expect(tokenizeExpression(`p-a1 add title="Hello World" pinned=true count=3`)).toEqual([
      "p-a1",
      "add",
      "title=Hello World",
      "pinned=true",
      "count=3",
    ])

    expect(parsePayloadTokens(["title=Hello", "count=2", "done=false"])).toEqual({
      title: "Hello",
      count: 2,
      done: false,
    })

    expect(parsePayloadTokens([`{"title":"JSON Note","tags":["a","b"]}`])).toEqual({
      title: "JSON Note",
      tags: ["a", "b"],
    })
  })

  it("parses service, daemon, skills, pages, open, close, reload, pack, permit, revoke, diagnose, view, and act", () => {
    expect(parseCliArgs(["service"])).toMatchObject({ kind: "service", subcommand: "status" })
    expect(parseCliArgs(["service", "install"])).toMatchObject({ kind: "service", subcommand: "install" })
    expect(parseCliArgs(["service", "remove"])).toMatchObject({ kind: "service", subcommand: "remove" })
    expect(parseCliArgs(["daemon", "start", "--port", "0", "--foreground"])).toMatchObject({
      kind: "daemon",
      subcommand: "start",
      foreground: true,
      flags: { port: 0 },
    })
    expect(parseCliArgs(["daemon", "restart"])).toMatchObject({
      kind: "daemon",
      subcommand: "restart",
    })

    expect(parseCliArgs(["skills"])).toMatchObject({ kind: "skills" })
    expect(parseCliArgs(["pages", "--all"])).toMatchObject({
      kind: "pages",
      flags: { all: true },
    })
    expect(parseCliArgs(["/"])).toMatchObject({ kind: "pages" })
    const openStudio = parseCliArgs(["open"])
    expect(openStudio.kind).toBe("open")
    expect(openStudio.kind === "open" ? openStudio.skill : "unexpected").toBeUndefined()
    expect(parseCliArgs(["open", "board", "--headless", "--id", "p-custom"])).toMatchObject({
      kind: "open",
      skill: "board",
      flags: { headless: true, id: "p-custom" },
    })
    expect(parseCliArgs(["close", "p-a1"])).toMatchObject({ kind: "close", pageId: "p-a1" })
    expect(parseCliArgs(["reload", "p-a1"])).toMatchObject({ kind: "reload", pageId: "p-a1" })
    expect(parseCliArgs(["pack", "notes"])).toMatchObject({ kind: "pack", skill: "notes" })
    expect(parseCliArgs(["permit", "notes"])).toMatchObject({ kind: "permit", skill: "notes" })
    expect(parseCliArgs(["revoke", "notes"])).toMatchObject({ kind: "revoke", skill: "notes" })
    expect(parseCliArgs(["diagnose", "p-a1"])).toMatchObject({ kind: "diagnose", pageId: "p-a1" })
    expect(parseCliArgs(["diagnose"])).toMatchObject({ kind: "diagnose" })

    expect(parseCliArgs(["p-a1", "/archive", "--full"])).toMatchObject({
      kind: "view",
      pageId: "p-a1",
      route: "/archive",
      flags: { full: true },
    })

    expect(parseCliArgs(["p-a1", "act", "add", "--gen", "2", `{"text":"hi"}`])).toMatchObject({
      kind: "act",
      pageId: "p-a1",
      handle: "add",
      payload: { text: "hi" },
      flags: { gen: 2 },
    })

    expect(parseCliArgs(["p-b2", "/", "add_card", "title=Ship it", "col=todo", "--gen", "4"])).toMatchObject({
      kind: "act",
      pageId: "p-b2",
      route: "/",
      handle: "add_card",
      payload: { title: "Ship it", col: "todo" },
      flags: { gen: 4 },
    })
  })

  it("parses repeatable -e multi-step batch expressions addressed by pageId", () => {
    const parsed = parseCliArgs([
      "--gen",
      "0",
      "-e",
      `p-a1 add text="first note"`,
      "-e",
      `p-a1 add text="second note"`,
      "-e",
      `p-a1 /`,
    ])

    expect(parsed.kind).toBe("batch")
    if (parsed.kind === "batch") {
      expect(parsed.flags.gen).toBe(0)
      expect(parsed.steps).toEqual([
        { kind: "act", pageId: "p-a1", handle: "add", payload: { text: "first note" } },
        { kind: "act", pageId: "p-a1", handle: "add", payload: { text: "second note" } },
        { kind: "view", pageId: "p-a1", route: "/" },
      ])
    }
  })
})
