// A root's one entry: serve a session, or register it in ~/.baba/sessions/<id>/open.json and forward to the client.
// Supports a lazy factory so cold-start registration never eagerly initializes the shell or supervisor before `--serve`.
import { mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { spawn } from "node:child_process"
import type { RootDefinition } from "../root.ts"
import { startRuntime, type RuntimeOptions } from "../runtime/runtime.ts"
import { adoptHome } from "../provision.ts"
import { recordSessionCwd, sessionCwd, stateDir } from "../state/state.ts"
import { bv, load, save, sessionArgs, registryFile, type OpenRoot } from "./bv.ts"

export type ServeConfig = Pick<RuntimeOptions, "dev" | "watch" | "code" | "codeChanged" | "proxy" | "agent" | "mount">
export type LazyRoot = () => Promise<{ root: RootDefinition; serve?: ServeConfig }> | { root: RootDefinition; serve?: ServeConfig }

export async function main(root: RootDefinition, serve?: ServeConfig): Promise<void>
export async function main(name: string, init: LazyRoot): Promise<void>
export async function main(nameOrRoot: string | RootDefinition, serveOrInit: ServeConfig | LazyRoot = {}): Promise<void> {
  const args = process.argv.slice(2)
  const name = typeof nameOrRoot === "string" ? nameOrRoot : nameOrRoot.name

  process.env.BABAVOSS_HOME ??= join(homedir(), ".baba")
  if (process.env.BABAVOSS_SETTINGS === undefined) adoptHome()

  if (args[0] === "--serve") {
    const built = typeof nameOrRoot === "string" ? await (serveOrInit as LazyRoot)() : { root: nameOrRoot, serve: serveOrInit as ServeConfig }
    const successor = () =>
      spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
        cwd: process.cwd(),
        detached: true,
        stdio: ["ignore", "ignore", "inherit"],
      }).unref()

    if (!(await startRuntime(built.root, ["--session", args[1]!], { ...built.serve, command: args[2] ?? name, successor }))) process.exit(0)

    return
  }

  // A reader that stops early, as `| head -1` does, has had all it asked for: end quietly, as bin/baba.ts does.
  process.stdout.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") process.exit(0)
    throw error
  })

  try {
    const { session } = sessionArgs([...args])
    const state = stateDir({ name }, { id: session })
    const file = registryFile(session)
    const command = process.env.BABAVOSS_COMMAND ?? (name === "baba" ? "baba" : name)

    try {
      mkdirSync(process.env.BABAVOSS_HOME, { recursive: true })
      recordSessionCwd(state, process.cwd())

      const roots = load<Record<string, OpenRoot>>(file) ?? {}

      roots[name] = { ...roots[name], directory: sessionCwd(state)!, entry: resolve(process.argv[1]!), state, command }
      save(file, roots)
    } catch {
      throw new Error("cannot register the root in its state folder; allow writing the registry (under a sandbox, in the harness settings)")
    }

    process.exitCode = await bv(args, name, command)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = error instanceof SyntaxError ? 2 : 1
  }
}
