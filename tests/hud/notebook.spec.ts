// Confirm a disposable version-one notebook remains readable across the React migration.
import { expect, test } from "bun:test"
import { createCipheriv, pbkdf2Sync, randomBytes, randomUUID } from "node:crypto"
import { seal, unlock } from "../../examples/asombro/babas/ideas/notebook.ts"

test("Asombro opens a version-one revision and saves with the existing key and a new nonce", async () => {
  const pass = randomUUID()
  const items = [
    { id: randomUUID(), title: randomUUID(), text: randomUUID(), tags: "", stage: "Seed", updated: Date.now() },
  ]
  const salt = randomBytes(16)
  const nonce = randomBytes(12)
  const key = pbkdf2Sync(pass, salt, 600000, 32, "sha256")
  const cipher = createCipheriv("aes-256-gcm", key, nonce)
  const body = Buffer.concat([cipher.update(JSON.stringify(items)), cipher.final(), cipher.getAuthTag()])
  const data = {
    version: 1 as const,
    salt: salt.toString("base64"),
    nonce: nonce.toString("base64"),
    body: body.toString("base64"),
  }
  const loaded = await unlock(pass, { revision: 3, data })
  expect(loaded.items).toEqual(items)
  expect(loaded.revision).toBe(3)
  const saved = await seal(loaded, loaded.items)
  expect(saved.salt).toBe(data.salt)
  expect(saved.nonce).not.toBe(data.nonce)
  expect((await unlock(pass, { revision: 4, data: saved })).items).toEqual(items)
})
