// Shared HTTP request body reader with a hard byte limit for doors, standalone surfaces, supervisor proxies, and the front door.
import type { IncomingMessage } from "node:http"

export const MAX_BODY_BYTES = 4 * 1024 * 1024

export class BodyTooLargeError extends Error {
  constructor() {
    super("request body too large")
  }
}

/** Reads an incoming HTTP request body as a Buffer, rejecting with BodyTooLargeError once `maxBytes` is exceeded. */
export const readBody = (req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<Buffer> =>
  new Promise<Buffer>((done, fail) => {
    const chunks: Buffer[] = []
    let bytes = 0
    let settled = false

    req.on("data", (chunk: Buffer) => {
      if (settled) return
      bytes += chunk.length
      if (bytes > maxBytes) {
        settled = true
        req.resume()
        fail(new BodyTooLargeError())

        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => {
      if (settled) return
      settled = true
      done(Buffer.concat(chunks))
    })
    req.on("error", (error) => {
      if (settled) return
      settled = true
      fail(error)
    })
  })

/** Reads an incoming HTTP request body as UTF-8 text, enforcing `maxBytes`. */
export const readText = async (req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<string> => (await readBody(req, maxBytes)).toString("utf8")
