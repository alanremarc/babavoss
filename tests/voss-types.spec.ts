// The one type file of the framework is current, and enough to check a baba outside this repository.
import { expect, test } from "bun:test"
import { resolve } from "node:path"
import ts from "typescript"
import { target, voss } from "../scripts/build-types.ts"

test("voss.d.ts says what the framework exports", async () => {
  expect(await Bun.file(target).text()).toBe(await voss())
}, 30000)

test("a baba and its tools check against voss.d.ts alone", () => {
  const assets = resolve(import.meta.dir, "../skills/babavoss/assets")
  const program = ts.createProgram(
    [
      target,
      ...["column", "reader"].map((name) => resolve(assets, name, "main.tsx")),
      resolve(import.meta.dir, "typed-tools.ts"),
    ],
    {
      strict: true,
      noEmit: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.Preserve,
      target: ts.ScriptTarget.ESNext,
      allowImportingTsExtensions: true,
      types: [],
    }
  )
  const problems = ts.getPreEmitDiagnostics(program)
  expect(problems.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))).toEqual([])
}, 30000)
