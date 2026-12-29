// The private document uses the existing version-one Web Crypto envelope.
export interface Idea {
  id: string
  title: string
  text: string
  tags: string
  stage: string
  updated: number
}
export interface Envelope {
  version: number
  salt: string
  nonce: string
  body: string
}
export interface Snapshot {
  revision: number
  data: Envelope | null
}
export interface Notebook {
  key: CryptoKey
  salt: Uint8Array<ArrayBuffer>
  items: Idea[]
  revision: number
}
const utf = new TextEncoder()
function encode(bytes: Uint8Array) {
  let text = ""
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}
const decode = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
export async function decrypt(key: CryptoKey, data: Envelope) {
  if (data.version !== 1) throw Error("Unsupported notebook version")
  const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(data.nonce) }, key, decode(data.body))
  const items: Idea[] = JSON.parse(new TextDecoder().decode(bytes))
  if (!Array.isArray(items)) throw Error("Invalid notebook")
  return items
}
export async function unlock(pass: string, { revision, data }: Snapshot): Promise<Notebook> {
  const salt = data ? decode(data.salt) : crypto.getRandomValues(new Uint8Array(16))
  const base = await crypto.subtle.importKey("raw", utf.encode(pass), "PBKDF2", false, ["deriveKey"])
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  )
  return { key, salt, revision, items: data ? await decrypt(key, data) : [] }
}
export async function seal({ key, salt }: Notebook, items: Idea[]): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const bytes = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, utf.encode(JSON.stringify(items)))
  return { version: 1, salt: encode(salt), nonce: encode(iv), body: encode(new Uint8Array(bytes)) }
}
