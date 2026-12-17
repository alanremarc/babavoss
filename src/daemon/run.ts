// Standalone executable entrypoint for launching the Surface OS Host Daemon process

import { SurfaceDaemon } from "./server.ts"

const args = process.argv.slice(2)
let home: string | undefined
let port: number | undefined
let projectDir: string | undefined

for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]

  if (arg === "--home" && args[i + 1]) {
    home = args[i + 1]
    i += 1
  } else if (arg === "--port" && args[i + 1]) {
    port = Number(args[i + 1])
    i += 1
  } else if (arg === "--project" && args[i + 1]) {
    projectDir = args[i + 1]
    i += 1
  }
}

const daemon = new SurfaceDaemon({
  ...(home ? { home } : {}),
  ...(port !== undefined && !Number.isNaN(port) ? { port } : {}),
  ...(projectDir ? { defaultProjectDir: projectDir } : {}),
})

const info = await daemon.start()
console.log(`surface-daemon listening on http://127.0.0.1:${info.port} (pid=${info.pid}, home=${info.home})`)

const shutdown = async () => {
  await daemon.stop()
  process.exit(0)
}

process.on("SIGINT", () => {
  void shutdown()
})
process.on("SIGTERM", () => {
  void shutdown()
})
