// Shared HTTP request body reader: collects chunks up to the limit and rejects oversized streams once while draining them.
import { Readable } from "node:stream"
import type { IncomingMessage } from "node:http"
import { describe, expect, test } from "bun:test"
import { BodyTooLargeError, readBody, readText } from "../../framework/core/surface/http.ts"

const streamOf = (chunks: (string | Buffer)[]): IncomingMessage => Readable.from(chunks.map((c) => (typeof c === "string" ? Buffer.from(c) : c))) as unknown as IncomingMessage

describe("readBody", () => {
  test("reads chunks as Buffer or UTF-8 text within the limit", async () => {
    expect((await readBody(streamOf(["hello ", "world"]), 64)).toString("utf8")).toBe("hello world")
    expect(await readText(streamOf(["a", "b", "c"]), 3)).toBe("abc")
  })

  test("rejects once with BodyTooLargeError when the byte limit is exceeded", async () => {
    await expect(readBody(streamOf(["1234", "5678", "90"]), 6)).rejects.toBeInstanceOf(BodyTooLargeError)
    await expect(readText(streamOf(["abcdefg"]), 4)).rejects.toBeInstanceOf(BodyTooLargeError)
  })
})
