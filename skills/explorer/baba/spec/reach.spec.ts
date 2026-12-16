// The engine of a change's reach: imports and quoted paths read from a text, the graph of a set of files, distance from
// what is touched, and the package's entries.
import { expect, test } from "bun:test"
import { entries, graph, imports, isSpec, reach, reachersOf, resolved, runs, ships, specsOf } from "../src/reach.ts"

const FILES = new Set(["src/a.ts", "src/b.ts", "src/c/index.ts", "src/d.tsx", "bin/cli.ts", "spec/a.spec.ts", "README.md"])
const OWN = entries(JSON.stringify({ name: "pkg", bin: { cli: "./bin/cli.ts" }, exports: { ".": "./src/c/index.ts", "./a": { import: "./src/a.ts" }, "./package.json": "./package.json" } }))
const TEXTS = {
  "src/b.ts": 'import { a } from "./a.ts"\n',
  "src/c/index.ts": 'export * from "../b"\n// import "./not-this.ts"\n',
  "src/d.tsx": 'const lazy = () => import("pkg")\n',
  "bin/cli.ts": 'import type {\n  A,\n} from "../src/a.ts"\nimport "../src/d"\n',
  "spec/a.spec.ts": 'import { b } from "../src/b.ts"\n',
}

test("a text's imports: static, multi-line, type, re-export, side-effect and dynamic, and none a comment shows", () => {
  expect(imports(TEXTS["bin/cli.ts"])).toEqual(["../src/a.ts", "../src/d"])
  expect(imports(TEXTS["src/c/index.ts"])).toEqual(["../b"])
  expect(imports(TEXTS["src/d.tsx"])).toEqual(["pkg"])
  expect(imports('/* import "x" */ export { y } from "./y"')).toEqual(["./y"])
  // A line comment holding `/*` ends at its line, and a string holding `//` is no comment.
  expect(imports('// header/* and toolbar/*\nimport { a } from "./a.ts"\nconst u = "http://x"\nimport "./b.ts"\n')).toEqual(["./a.ts", "./b.ts"])
})

test("the entries a package.json opens, and an import resolved by path or by the package's own name", () => {
  expect(OWN).toEqual([
    { name: "bin cli", file: "bin/cli.ts" },
    { name: "pkg", file: "src/c/index.ts" },
    { name: "pkg/a", file: "src/a.ts" },
    { name: "pkg/package.json", file: "package.json" },
  ])
  expect(entries("not json")).toEqual([])
  expect(entries(JSON.stringify({ name: "solo", bin: "./x.ts", exports: "./y.ts" }))).toEqual([
    { name: "bin solo", file: "x.ts" },
    { name: "solo", file: "y.ts" },
  ])
  expect(resolved("src/c/index.ts", "../b", FILES, OWN)).toBe("src/b.ts")
  expect(resolved("src/x.ts", "./c", FILES, OWN)).toBe("src/c/index.ts")
  expect(resolved("src/d.tsx", "pkg", FILES, OWN)).toBe("src/c/index.ts")
  expect(resolved("src/d.tsx", "react", FILES, OWN)).toBeUndefined()
})

test("what a touched file reaches, by distance, and the specs that reach it", () => {
  const by = graph(TEXTS, FILES, OWN)

  expect(by.imports["src/a.ts"]).toEqual(["bin/cli.ts", "src/b.ts"])
  expect(Object.fromEntries(reach(["src/a.ts"], by))).toEqual({ "bin/cli.ts": 1, "src/b.ts": 1, "src/c/index.ts": 2, "spec/a.spec.ts": 2, "src/d.tsx": 3 })
  // A touched file is never reached, and what two touched files reach is told at its nearest.
  expect(Object.fromEntries(reach(["src/a.ts", "src/c/index.ts"], by))).toEqual({ "bin/cli.ts": 1, "src/b.ts": 1, "spec/a.spec.ts": 2, "src/d.tsx": 1 })
  expect(specsOf("src/a.ts", by)).toEqual(["spec/a.spec.ts"])
  expect(specsOf("src/d.tsx", by)).toEqual([])
  expect([isSpec("spec/a.ts"), isSpec("x/y.test.tsx"), isSpec("spec/a.spec.ts")]).toEqual([false, true, true])
  expect([ships("spec/support/notes.ts"), ships("src/a.ts"), ships("README.md")]).toEqual([false, true, false])
})

test("a quoted path to a file of the tree is an edge of its own kind: a script started, or the CLI a spec runs", () => {
  const files = new Set(["bin/cli.ts", "src/scripts/open.ts", "src/a.ts", "spec/cli.spec.ts"])
  const texts = {
    "bin/cli.ts": 'import { a } from "../src/a.ts"\nconst ROOT = new URL("../src/scripts/open.ts", import.meta.url)\nconst not = "../src/missing.ts"\n',
    "spec/cli.spec.ts": 'spawnSync("bun", [join(root, "bin/cli.ts")])\n',
  }
  const g = graph(texts, files, [])

  expect(runs("bin/cli.ts", texts["bin/cli.ts"], files)).toEqual(["src/scripts/open.ts"])
  expect(reachersOf("src/scripts/open.ts", g)).toEqual([{ path: "bin/cli.ts", by: "runs" }])
  expect(reachersOf("src/a.ts", g)).toEqual([{ path: "bin/cli.ts", by: "imports" }])
  expect(Object.fromEntries(reach(["src/scripts/open.ts"], g))).toEqual({ "bin/cli.ts": 1, "spec/cli.spec.ts": 2 })
  expect(specsOf("src/scripts/open.ts", g)).toEqual(["spec/cli.spec.ts"])
})
