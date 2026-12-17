// Isolated Bun Worker HeadlessRuntime fallback adapter

import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { HeadlessInstance, HeadlessLaunchSpec, HeadlessRuntime } from "../contracts/index.ts"

const WORKER_SCRIPT_URL = new URL("./worker-sandbox.ts", import.meta.url).href

const LOCAL_IMPORT_RE = /^\s*import\s*\{[^}]*\}\s*from\s*["'](\.\/[^"']+)["']\s*;?\s*$/gm

export async function loadHeadlessBundleFromDir(dir: string): Promise<string> {
  const entry = await readFile(join(dir, "surface.js"), "utf8")
  const seen = new Set<string>()
  const chunks: string[] = []

  async function inlineImports(code: string): Promise<string> {
    const matches = [...code.matchAll(LOCAL_IMPORT_RE)]

    for (const match of matches) {
      const rel = match[1]!

      if (seen.has(rel)) {
        continue
      }
      seen.add(rel)
      const chunkCode = await readFile(join(dir, rel), "utf8")
      const resolvedChunk = await inlineImports(chunkCode)
      chunks.push(resolvedChunk)
    }

    return code.replace(LOCAL_IMPORT_RE, "")
  }

  const strippedEntry = await inlineImports(entry)

  return chunks.length > 0 ? `${chunks.join("\n")}\n${strippedEntry}` : entry
}

async function resolveEntryCode(spec: HeadlessLaunchSpec): Promise<string> {
  if (spec.entryBundleCode !== undefined) {
    return spec.entryBundleCode
  }

  if (spec.skill.mode === "packed") {
    return loadHeadlessBundleFromDir(spec.skill.distDir)
  }

  const built = await Bun.build({
    entrypoints: [spec.skill.entryPath],
    target: "browser",
    format: "esm",
  })

  if (!built.success || !built.outputs[0]) {
    const logs = built.logs.map((l) => l.message).join("\n")
    throw new Error(`Failed to bundle ${spec.skill.name} for headless worker: ${logs}`)
  }

  return built.outputs[0].text()
}

export class WorkerHeadlessRuntime implements HeadlessRuntime {
  readonly name = "worker"

  async isAvailable(): Promise<boolean> {
    return typeof Worker === "function"
  }

  async launch(spec: HeadlessLaunchSpec): Promise<HeadlessInstance> {
    const entryBundleCode = await resolveEntryCode(spec)
    const id = `worker-${crypto.randomUUID().slice(0, 8)}`
    const worker = new Worker(WORKER_SCRIPT_URL, { type: "module" })

    const booted = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`WorkerHeadlessRuntime timed out booting ${spec.skill.name}`))
      }, 10_000)

      worker.addEventListener("message", (event: MessageEvent<{ ok?: boolean; error?: string }>) => {
        clearTimeout(timer)
        if (event.data?.ok) {
          resolve()
        } else {
          reject(new Error(event.data?.error ?? `Worker failed to boot ${spec.skill.name}`))
        }
      }, { once: true })

      worker.addEventListener("error", (event) => {
        clearTimeout(timer)
        reject(new Error(`Worker error in ${spec.skill.name}: ${event.message}`))
      }, { once: true })
    })

    worker.postMessage({
      rpcUrl: spec.rpcUrl,
      launchToken: spec.launchToken,
      skill: spec.skill.name,
      pageId: spec.pageId,
      entryBundleCode,
    })

    await booted

    return {
      id,
      backend: this.name,
      async stop(): Promise<void> {
        worker.terminate()
      },
    }
  }
}
