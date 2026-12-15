// Test runner entrypoint invoking bv() in a child process for whole-runtime specs.
import { bv } from "../../framework/runtime/bv/bv.ts"

process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(0)
  throw error
})

process.exit(await bv(process.argv.slice(2)))
