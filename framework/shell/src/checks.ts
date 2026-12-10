// Surface Checks runner & JUnit XML scenario tree parser: runs a surface's fast specs (`*.spec.ts`, excluding
// `*.whole.spec.ts`) via `bun test --reporter=junit`, parses nested `<testsuite>` / `<testcase>` trees into a clean
// behavioral scenario tree, and builds a high-level narrative of the surface's intended behavior.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, relative } from "node:path"

export type CheckStatus = "passed" | "failed" | "skipped"

export type CheckCase = {
  name: string
  status: CheckStatus
  durationMs: number
  assertions: number
  file?: string
  line?: number
  failure?: string
}

export type CheckSuite = {
  name: string
  file?: string
  suites: CheckSuite[]
  cases: CheckCase[]
}

export type SurfaceChecks = {
  surface: string
  status: "passed" | "failed" | "empty" | "error"
  ranAt: number
  durationMs: number
  total: number
  passed: number
  failed: number
  skipped: number
  assertions: number
  specFiles: string[]
  narrative: string
  suites: CheckSuite[]
  error?: string
}

const decodeXml = (raw: string): string =>
  raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(parseInt(num, 10)))
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")

const parseAttrs = (raw: string): Record<string, string> => {
  const attrs: Record<string, string> = {}

  for (const match of raw.matchAll(/([a-zA-Z0-9_:-]+)="([^"]*)"/g)) {
    attrs[match[1]!] = decodeXml(match[2]!)
  }

  return attrs
}

type XmlNode = {
  tag: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

/** Minimal recursive XML parser tailored to Bun's JUnit output. */
function parseXmlNodes(xml: string): XmlNode[] {
  const root: XmlNode = { tag: "root", attrs: {}, children: [], text: "" }
  const stack: XmlNode[] = [root]
  const clean = xml.replace(/<\?[\s\S]*?\?>/g, "").replace(/<!--[\s\S]*?-->/g, "")
  const tokenRe = /<(\/)?([a-zA-Z0-9_:-]+)([^>]*?)(\/)?>|<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+)/g

  for (const match of clean.matchAll(tokenRe)) {
    const [, closing, tag, attrStr, selfClosing, cdata, text] = match
    const top = stack.at(-1)!

    if (cdata !== undefined) {
      top.text += cdata
    } else if (text !== undefined) {
      if (text.trim()) top.text += decodeXml(text)
    } else if (closing) {
      if (stack.length > 1 && top.tag === tag) stack.pop()
    } else if (tag) {
      const node: XmlNode = { tag, attrs: parseAttrs(attrStr ?? ""), children: [], text: "" }

      top.children.push(node)
      if (!selfClosing) stack.push(node)
    }
  }

  return root.children
}

const prettySuiteName = (raw: string): string => {
  if (!raw.endsWith(".ts") && !raw.endsWith(".tsx")) return raw
  const base = basename(raw).replace(/\.spec\.tsx?$/, "")

  if (base === "surface") return "Core behavior"

  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ")
}

function toCheckCase(node: XmlNode): CheckCase {
  const failureNode = node.children.find((c) => c.tag === "failure" || c.tag === "error")
  const skippedNode = node.children.find((c) => c.tag === "skipped")
  const status: CheckStatus = failureNode ? "failed" : skippedNode ? "skipped" : "passed"
  const sec = Number(node.attrs.time ?? 0)
  const assertions = Number(node.attrs.assertions ?? 0)
  const line = node.attrs.line ? Number(node.attrs.line) : undefined
  const failureText = failureNode ? [failureNode.attrs.message, failureNode.text.trim()].filter(Boolean).join("\n").trim() : undefined

  return {
    name: node.attrs.name || "unnamed scenario",
    status,
    durationMs: Number.isFinite(sec) ? Math.round(sec * 1000 * 10) / 10 : 0,
    assertions: Number.isFinite(assertions) ? assertions : 0,
    ...(node.attrs.file && { file: node.attrs.file }),
    ...(line !== undefined && Number.isFinite(line) && { line }),
    ...(failureText && { failure: failureText }),
  }
}

function toCheckSuite(node: XmlNode): CheckSuite {
  const suites = node.children.filter((c) => c.tag === "testsuite").map(toCheckSuite)
  const cases = node.children.filter((c) => c.tag === "testcase").map(toCheckCase)

  return {
    name: prettySuiteName(node.attrs.name || "Scenarios"),
    ...(node.attrs.file && { file: node.attrs.file }),
    suites,
    cases,
  }
}

/** Unwraps single file-wrapper suites that only contain named `describe` child suites so the tree stays story-first. */
function normalizeSuites(raw: CheckSuite[]): CheckSuite[] {
  const out: CheckSuite[] = []

  for (const suite of raw) {
    if (suite.cases.length === 0 && suite.suites.length > 0 && suite.file) {
      out.push(...suite.suites)
    } else {
      out.push(suite)
    }
  }

  return out
}

function countTree(suites: readonly CheckSuite[]): { total: number; passed: number; failed: number; skipped: number; assertions: number } {
  let total = 0
  let passed = 0
  let failed = 0
  let skipped = 0
  let assertions = 0

  const visit = (list: readonly CheckSuite[]) => {
    for (const s of list) {
      for (const c of s.cases) {
        total++
        assertions += c.assertions
        if (c.status === "passed") passed++
        else if (c.status === "failed") failed++
        else skipped++
      }
      visit(s.suites)
    }
  }

  visit(suites)

  return { total, passed, failed, skipped, assertions }
}

/** Synthesizes a high-level human narrative sentence summarizing the surface's verified behavior. */
export function buildChecksNarrative(
  surface: string,
  counts: { total: number; passed: number; failed: number; skipped: number; assertions: number },
  suites: readonly CheckSuite[]
): string {
  if (counts.total === 0) return `No fast behavioral specs found for ${surface} yet.`

  const groups = suites.map((s) => s.name).filter(Boolean)
  const coverage =
    groups.length === 1 && groups[0] !== "Core behavior"
      ? ` covering ${groups[0]}`
      : groups.length > 1
        ? ` across ${groups.slice(0, 3).join(", ")}${groups.length > 3 ? `, and ${groups.length - 3} more` : ""}`
        : ""
  const checksWord = counts.assertions === 1 ? "assertion" : "assertions"
  const storyWord = counts.total === 1 ? "scenario" : "scenarios"

  if (counts.failed > 0) {
    return `${counts.failed} of ${counts.total} ${storyWord} failing (${counts.passed} passing, ${counts.assertions} ${checksWord})${coverage}.`
  }
  if (counts.skipped > 0) {
    return `${counts.passed} of ${counts.total} ${storyWord} verified (${counts.skipped} skipped, ${counts.assertions} ${checksWord})${coverage}.`
  }

  return `All ${counts.total} ${storyWord} verified (${counts.assertions} ${checksWord})${coverage}.`
}

/** Parses Bun's JUnit XML output into a normalized scenario tree and counts. */
export function parseJunitXml(
  xml: string,
  surface: string
): {
  suites: CheckSuite[]
  total: number
  passed: number
  failed: number
  skipped: number
  assertions: number
  durationMs: number
  narrative: string
} {
  const nodes = parseXmlNodes(xml)
  const rootSuites = nodes.find((n) => n.tag === "testsuites")
  const rawSuiteNodes = rootSuites ? rootSuites.children.filter((c) => c.tag === "testsuite") : nodes.filter((n) => n.tag === "testsuite")
  const suites = normalizeSuites(rawSuiteNodes.map(toCheckSuite))
  const counts = countTree(suites)
  const sec = Number(rootSuites?.attrs.time ?? 0)
  const durationMs = Number.isFinite(sec) && sec > 0 ? Math.round(sec * 1000) : 0

  return {
    suites,
    ...counts,
    durationMs,
    narrative: buildChecksNarrative(surface, counts, suites),
  }
}

/** Finds all fast spec files (`*.spec.ts`/`*.spec.tsx`, excluding `*.whole.spec.*`) under a surface package. */
export function findSurfaceSpecs(surfaceDir: string): string[] {
  const specRoot = existsSync(join(surfaceDir, "spec")) ? join(surfaceDir, "spec") : surfaceDir
  const found: string[] = []
  const walk = (dir: string) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue
      const full = join(dir, entry.name)

      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && /\.spec\.tsx?$/.test(entry.name) && !/\.whole\.spec\.tsx?$/.test(entry.name)) {
        found.push(relative(surfaceDir, full))
      }
    }
  }

  walk(specRoot)

  return found
}

const CHECK_TIMEOUT_MS = 15_000

/** Runs a surface package's fast specs via `bun test --reporter=junit` and returns its live scenario tree & narrative. */
export async function runSurfaceChecks(surfaceDir: string, surfaceName: string): Promise<SurfaceChecks> {
  const ranAt = Date.now()
  const specFiles = findSurfaceSpecs(surfaceDir)

  if (!specFiles.length) {
    return {
      surface: surfaceName,
      status: "empty",
      ranAt,
      durationMs: 0,
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      assertions: 0,
      specFiles: [],
      narrative: buildChecksNarrative(surfaceName, { total: 0, passed: 0, failed: 0, skipped: 0, assertions: 0 }, []),
      suites: [],
    }
  }

  const scratch = mkdtempSync(join(tmpdir(), "baba-checks-"))
  const reportFile = join(scratch, "junit.xml")
  const started = Date.now()

  try {
    const proc = Bun.spawn([process.execPath, "test", "--reporter=junit", "--reporter-outfile", reportFile, ...specFiles], {
      cwd: surfaceDir,
      stdout: "pipe",
      stderr: "pipe",
    })
    const timer = setTimeout(() => {
      try {
        proc.kill()
      } catch {}
    }, CHECK_TIMEOUT_MS)

    const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]).finally(() =>
      clearTimeout(timer)
    )
    const elapsed = Date.now() - started

    if (existsSync(reportFile)) {
      const xml = readFileSync(reportFile, "utf8")
      const parsed = parseJunitXml(xml, surfaceName)

      return {
        surface: surfaceName,
        status: parsed.failed > 0 || exitCode !== 0 ? "failed" : parsed.total === 0 ? "empty" : "passed",
        ranAt,
        durationMs: parsed.durationMs || elapsed,
        total: parsed.total,
        passed: parsed.passed,
        failed: parsed.failed,
        skipped: parsed.skipped,
        assertions: parsed.assertions,
        specFiles,
        narrative: parsed.narrative,
        suites: parsed.suites,
      }
    }

    const detail = [stderr.trim(), stdout.trim()].filter(Boolean).join("\n").slice(0, 1200)

    return {
      surface: surfaceName,
      status: "error",
      ranAt,
      durationMs: elapsed,
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      assertions: 0,
      specFiles,
      narrative: `Checks failed to run for ${surfaceName}.`,
      suites: [],
      error: detail || `bun test exited with code ${exitCode}`,
    }
  } catch (error) {
    return {
      surface: surfaceName,
      status: "error",
      ranAt,
      durationMs: Date.now() - started,
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      assertions: 0,
      specFiles,
      narrative: `Checks failed to run for ${surfaceName}.`,
      suites: [],
      error: error instanceof Error ? error.message : String(error),
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}
