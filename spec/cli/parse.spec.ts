// Unit specs for surf CLI argument parsing, payload parsing, and -e batch expressions

import { describe, expect, it } from "bun:test"
import { parseCliArgs, parsePayloadTokens, tokenizeExpression } from "../../src/cli/parse.ts"

describe("surf CLI parser", () => {
  it("tokenizes quoted expressions and parses k=v or JSON payloads", () => {
    expect(tokenizeExpression(`notes add title="Hello World" pinned=true count=3`)).toEqual([
      "notes",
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

  it("parses daemon, ls, open, pack, permit, diagnose, view, and act commands", () => {
    expect(parseCliArgs(["daemon", "start", "--port", "0"])).toMatchObject({
      kind: "daemon",
      subcommand: "start",
      flags: { port: 0 },
    })

    expect(parseCliArgs(["/"])).toMatchObject({ kind: "ls" })
    expect(parseCliArgs(["ls", "--session", "dev"])).toMatchObject({
      kind: "ls",
      flags: { session: "dev" },
    })
    expect(parseCliArgs(["open", "board"])).toMatchObject({ kind: "open", skill: "board" })
    expect(parseCliArgs(["pack", "notes"])).toMatchObject({ kind: "pack", skill: "notes" })
    expect(parseCliArgs(["permit", "notes"])).toMatchObject({ kind: "permit", skill: "notes" })
    expect(parseCliArgs(["diagnose", "alpha"])).toMatchObject({ kind: "diagnose", targetSession: "alpha" })

    expect(parseCliArgs(["notes", "/archive", "--full"])).toMatchObject({
      kind: "view",
      skill: "notes",
      route: "/archive",
      flags: { full: true },
    })

    expect(parseCliArgs(["notes", "act", "add", "--gen", "2", `{"text":"hi"}`])).toMatchObject({
      kind: "act",
      skill: "notes",
      handle: "add",
      payload: { text: "hi" },
      flags: { gen: 2 },
    })

    expect(parseCliArgs(["board", "/", "add_card", "title=Ship it", "col=todo", "--gen", "4"])).toMatchObject({
      kind: "act",
      skill: "board",
      route: "/",
      handle: "add_card",
      payload: { title: "Ship it", col: "todo" },
      flags: { gen: 4 },
    })
  })

  it("parses repeatable -e multi-step batch expressions", () => {
    const parsed = parseCliArgs([
      "--session",
      "s1",
      "--gen",
      "0",
      "-e",
      `notes add text="first note"`,
      "-e",
      `notes add text="second note"`,
      "-e",
      `notes /`,
    ])

    expect(parsed.kind).toBe("batch")
    if (parsed.kind === "batch") {
      expect(parsed.flags.gen).toBe(0)
      expect(parsed.steps).toEqual([
        { kind: "act", skill: "notes", handle: "add", payload: { text: "first note" } },
        { kind: "act", skill: "notes", handle: "add", payload: { text: "second note" } },
        { kind: "view", skill: "notes", route: "/" },
      ])
    }
  })
})
