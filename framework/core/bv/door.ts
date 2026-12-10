// A root's one entry: serve a session, or register it and pass its request to the standalone client.
import { chmodSync, copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { spawn } from "node:child_process"
import type { RootDefinition } from "../root.ts"
import { startRuntime, type RuntimeOptions } from "../runtime/runtime.ts"
import { adoptHome, STATE_DIR } from "../provision.ts"
import { recordSessionCwd, sessionCwd, stateDir } from "../state/state.ts"
import { bv, VERSION, load, save, sessionArgs, registryFile, type OpenRoot } from "./bv.ts"

export async function main(root: RootDefinition, serve: Pick<RuntimeOptions, "dev" | "watch" | "code" | "codeChanged" | "proxy"> = {}) {
  const args = process.argv.slice(2)
  const project = process.cwd() === realpathSync(homedir()) ? undefined : process.cwd()

  process.env.BABAVOSS_HOME ??= root.name === "baba" ? join(homedir(), ".baba", STATE_DIR) : join(project ?? homedir(), ".baba", STATE_DIR)
  if (process.env.BABAVOSS_SETTINGS === undefined) adoptHome()

  if (args[0] === "--serve") {
    const successor = () =>
      spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
        cwd: process.cwd(),
        detached: true,
        stdio: ["ignore", "ignore", "inherit"],
      }).unref()

    if (!(await startRuntime(root, ["--session", args[1]!], { ...serve, command: args[2] ?? `bv ${root.name}`, successor }))) process.exit(0)

    return
  }
  try {
    const session = sessionArgs([...args])
    const state = stateDir(root, { id: session })
    const file = registryFile(session)

    try {
      mkdirSync(process.env.BABAVOSS_HOME, { recursive: true })
      if (project && root.name !== "baba") writeFileSync(join(process.env.BABAVOSS_HOME, ".gitignore"), "*\n")
      recordSessionCwd(state, process.cwd())

      const roots = load<Record<string, OpenRoot>>(file) ?? {}

      roots[root.name] = { ...roots[root.name], directory: sessionCwd(state)!, entry: resolve(process.argv[1]!), state }
      save(file, roots)
    } catch {
      throw new Error("cannot register the root in its state folder; allow writing the registry (under a sandbox, in the harness settings)")
    }

    const local = project !== undefined && process.env.BABAVOSS_BIN === undefined
    let command: string

    if (root.name === "baba" && process.env.BABAVOSS_BIN === undefined) {
      command = process.env.BABAVOSS_COMMAND ?? "baba"
    } else {
      const bin = process.env.BABAVOSS_BIN ?? (project ? join(process.env.BABAVOSS_HOME, "bin") : dirname(process.execPath))
      const target = join(bin, "bv")
      const client = local ? relative(project, target) : "bv"

      command = `${client} ${root.name}`
      try {
        if (local) mkdirSync(bin, { recursive: true })

        let version = 0

        try {
          version = Number(/export const VERSION = (\d+)/.exec(readFileSync(target, "utf8"))?.[1] ?? 0)
        } catch {}
        if (version < VERSION) {
          copyFileSync(new URL("./bv.ts", import.meta.url), target)
          chmodSync(target, 0o755)
        }
      } catch {
        command = `bun '${resolve(process.argv[1]!).replaceAll("'", "'\"'\"'")}'`
        console.log(`cannot put bv beside bun at ${target}; allow writing there (under a sandbox, in the harness settings); use ${command}`)
      }
      try {
        const word = join(dirname(target), root.name)
        const called = local ? relative(project!, word) : root.name
        const existing = local ? undefined : Bun.which(root.name)
        const ours = (path: string) => {
          try {
            return realpathSync(path) === realpathSync(target)
          } catch {
            return false
          }
        }

        if (command === `${client} ${root.name}` && (!existing || ours(existing))) {
          if (!ours(word)) {
            if (local && lstatSync(word, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(word)
            symlinkSync(local ? "bv" : target, word)
          }
          command = called
        }
      } catch {}
    }

    const roots = load<Record<string, OpenRoot>>(file)!

    roots[root.name]!.command = command
    save(file, roots)
    process.exitCode = await bv(args, root.name, command)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = error instanceof SyntaxError ? 2 : 1
  }
}
