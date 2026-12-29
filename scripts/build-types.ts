// Write everything a baba can import from "voss" into one file, for the type checker and for the agent that reads it.
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import ts from "typescript"

const root = resolve(import.meta.dir, "..")
export const target = resolve(root, "skills/babavoss/references/voss.d.ts")

export async function voss() {
  const entry = resolve(root, "hud/baba.ts")
  const { config } = ts.readConfigFile(resolve(root, "tsconfig.json"), ts.sys.readFile)
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root)
  const files = new Map<string, string>()
  // The contract of tools is a module of its own, which declarations import and babas only mention.
  const contract = resolve(root, "hud/contracts/tools")
  const program = ts.createProgram([entry, resolve(root, "hud/contracts/sdk.ts"), contract + ".ts"], {
    ...options,
    noEmit: false,
    declaration: true,
    emitDeclarationOnly: true,
  })
  program.emit(undefined, (name, text) => files.set(name.replace(/\.d\.ts$/, ""), text))
  const sources = new Map(
    [...files].map(([name, text]) => [name, ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true)])
  )
  const from = (name: string, to: ts.Expression) =>
    resolve(name, "..", (to as ts.StringLiteral).text).replace(/\.tsx?$/, "")
  const module = (statement: ts.Statement) =>
    (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) && statement.moduleSpecifier

  // The entry says what is public. Everything else is only here because something public mentions it.
  const top = resolve(root, "hud/baba")
  const order: string[] = []
  const wanted: string[] = []
  const add = (name: string, names?: readonly string[]) => {
    const source = sources.get(name)
    if (!source) throw Error("No declarations for " + name)
    if (!order.includes(name)) order.push(name)
    for (const statement of source.statements) {
      const exported = /^export /.test(statement.getText(source)) ? declared(statement, source) : []
      wanted.push(...exported.filter((key) => !names || names.includes(key)))
      if (ts.isExportDeclaration(statement) && !statement.moduleSpecifier && statement.exportClause)
        wanted.push(...(statement.exportClause as ts.NamedExports).elements.map((e) => e.name.text))
    }
  }
  for (const statement of sources.get(top)!.statements) {
    const path = module(statement)
    if (!path || !ts.isExportDeclaration(statement)) continue
    const clause = statement.exportClause as ts.NamedExports | undefined
    add(
      from(top, path),
      clause?.elements.map((e) => e.name.text)
    )
  }
  wanted.push("mount")
  for (const name of sources.keys()) if (!order.includes(name) && name !== contract) order.push(name)

  const where = new Map<string, { file: string; statement: ts.Statement }>()
  const packages = new Map<string, Set<string>>()
  for (const file of order) {
    const source = sources.get(file)!
    for (const statement of source.statements) {
      const path = module(statement)
      if (path && ts.isImportDeclaration(statement) && !(path as ts.StringLiteral).text.startsWith("."))
        packages.set((path as ts.StringLiteral).text, new Set())
      for (const name of declared(statement, source)) if (!where.has(name)) where.set(name, { file, statement })
    }
  }
  // A component is told by its props, not by how it takes them apart.
  const short = (statement: ts.Statement, text: string) => {
    if (!ts.isFunctionDeclaration(statement)) return text
    for (const parameter of statement.parameters)
      if (ts.isObjectBindingPattern(parameter.name)) text = text.replace(parameter.name.getText(), "props")
    return text
  }
  const kept = new Set<ts.Statement>()
  const react = new Set<string>()
  const tools = new Set<string>()
  const visit = (name: string) => {
    const found = where.get(name)
    if (!found || kept.has(found.statement)) return
    kept.add(found.statement)
    const source = sources.get(found.file)!
    const imported = new Map<string, string>()
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement)) continue
      const path = (statement.moduleSpecifier as ts.StringLiteral).text
      const names = statement.importClause?.namedBindings
      if (names && ts.isNamedImports(names)) for (const e of names.elements) imported.set(e.name.text, path)
    }
    const walk = (node: ts.Node) => {
      if (ts.isIdentifier(node)) {
        const path = imported.get(node.text)
        if (path === "react") react.add(node.text)
        else if (path?.startsWith(".") && resolve(found.file, "..", path).replace(/\.ts$/, "") === contract)
          tools.add(node.text)
        else if (path && !path.startsWith(".")) throw Error(node.text + " comes from " + path)
        else visit(node.text)
      }
      ts.forEachChild(node, walk)
    }
    ts.forEachChild(found.statement, walk)
  }
  for (const name of wanted) visit(name)

  const parts = order.flatMap((file) => {
    const source = sources.get(file)!
    const own = source.statements.filter((s) => kept.has(s))
    if (!own.length) return []
    const text = own.map((statement) => {
      const names = declared(statement, source)
      const code = short(statement, statement.getFullText(source))
        .trim()
        .replace(/^\/\/.*\n/gm, "")
        .replace(/\b(?:React|import\("react"\))\.(\w+)/g, (_, name: string) => {
          react.add(name)
          return name
        })
        .replace(/^(\/\*[\s\S]*?\*\/\s*)?(export )?(declare )?/, "$1")
      const comment = /^\/\*[\s\S]*?\*\/\s*/.exec(code)?.[0] ?? ""
      return comment + (names.some((name) => wanted.includes(name)) ? "export " : "") + code.slice(comment.length)
    })
    return [text.join("\n")]
  })
  const shell = `// Generated by \`bun run build:types\`. Everything a baba can import from "voss" and its tools from "@voss/tools".
declare module "voss" {
import type { ${[...react].sort().join(", ")} } from "react"
import type { ${[...tools].sort().join(", ")} } from "@voss/tools"

${parts.join("\n\n")}

export {}
}

// What \`tools/index.ts\` of a package imports.
declare module "@voss/tools" {
${files
  .get(contract)!
  .replace(/^\/\/.*\n/gm, "")
  .replaceAll("export declare ", "export ")
  .replace(/^declare /gm, "")}
}

interface Window {
  voss: import("voss").BrowserSDK
}

${(await readFile(resolve(root, "hud/contracts/files.d.ts"), "utf8")).replace(/^\/\/.*\n/, "")}`
  const { format, resolveConfig } = await import("prettier")
  return format(shell, { ...(await resolveConfig(target)), parser: "typescript" })
}

function declared(statement: ts.Statement, source: ts.SourceFile): string[] {
  if (ts.isVariableStatement(statement))
    return statement.declarationList.declarations.map((d) => d.name.getText(source))
  const name = (statement as { name?: ts.Identifier }).name
  return name && !ts.isModuleDeclaration(statement) ? [name.text] : []
}

if (import.meta.main) await writeFile(target, await voss())
