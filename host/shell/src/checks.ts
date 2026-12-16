// Baba Checks runner & JUnit XML scenario tree parser: runs a baba's fast specs (`*.spec.ts`, excluding
// `*.whole.spec.ts`) via `bun test --reporter=junit`, parses nested `<testsuite>` / `<testcase>` trees into a clean
// behavioral scenario tree, and builds a high-level narrative of the baba's intended behavior. Edit Mode shows it as
// Tests, beside the baba's health (health.ts).
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, relative } from "node:path"
import type { HealthCheck } from "./health.ts"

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

export type BabaChecks = {
  baba: string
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

/** What `/_/checks/NAME` answers: the baba's fast specs, its tests, and its health beside them. */
export type BabaReport = { tests: BabaChecks; health: HealthCheck[] }

const decodeXml = (raw: string): string =>
  raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(parseInt(num, 10)))
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")

type XmlNode = {
  tag: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

const isNameChar = (ch: string) => /[a-zA-Z0-9_:-]/.test(ch)
const isSpace = (ch: string) => ch === " " || ch === "\t" || ch === "\n" || ch === "\r"

/**
 * Character-level XML scanner tailored to Bun's JUnit output: respects both `"..."` and `'...'` quoted attribute
 * values so `>` or `/>` inside test titles never truncates a tag, and preserves whitespace inside text nodes.
 */
function parseXmlNodes(xml: string): XmlNode[] {
  const root: XmlNode = { tag: "root", attrs: {}, children: [], text: "" }
  const stack: XmlNode[] = [root]
  const len = xml.length
  let i = 0

  const skipWs = () => {
    while (i < len && isSpace(xml[i]!)) i++
  }

  while (i < len) {
    const lt = xml.indexOf("<", i)

    if (lt === -1) {
      stack.at(-1)!.text += decodeXml(xml.slice(i))
      break
    }
    if (lt > i) stack.at(-1)!.text += decodeXml(xml.slice(i, lt))
    i = lt

    if (xml.startsWith("<![CDATA[", i)) {
      const end = xml.indexOf("]]>", i + 9)

      if (end === -1) {
        stack.at(-1)!.text += xml.slice(i + 9)
        break
      }
      stack.at(-1)!.text += xml.slice(i + 9, end)
      i = end + 3
      continue
    }
    if (xml.startsWith("<!--", i)) {
      const end = xml.indexOf("-->", i + 4)

      i = end === -1 ? len : end + 3
      continue
    }
    if (xml.startsWith("<?", i)) {
      const end = xml.indexOf("?>", i + 2)

      i = end === -1 ? len : end + 2
      continue
    }
    if (xml[i + 1] === "/") {
      const gt = xml.indexOf(">", i + 2)

      if (gt === -1) break
      const tag = xml.slice(i + 2, gt).trim()

      if (stack.length > 1 && stack.at(-1)!.tag === tag) stack.pop()
      i = gt + 1
      continue
    }

    i++
    const tagStart = i

    while (i < len && isNameChar(xml[i]!)) i++
    const tag = xml.slice(tagStart, i)

    if (!tag) {
      stack.at(-1)!.text += "<"
      continue
    }

    const attrs: Record<string, string> = {}
    let selfClosing = false

    while (i < len) {
      skipWs()
      if (i >= len) break
      if (xml[i] === ">") {
        i++
        break
      }
      if (xml[i] === "/" && xml[i + 1] === ">") {
        selfClosing = true
        i += 2
        break
      }

      const nameStart = i

      while (i < len && isNameChar(xml[i]!)) i++
      const attrName = xml.slice(nameStart, i)

      if (!attrName) {
        i++
        continue
      }
      skipWs()
      if (xml[i] !== "=") continue
      i++
      skipWs()

      const quote = xml[i]

      if (quote === '"' || quote === "'") {
        i++
        const valStart = i

        while (i < len && xml[i] !== quote) i++
        attrs[attrName] = decodeXml(xml.slice(valStart, i))
        if (i < len) i++
      } else {
        const valStart = i

        while (i < len && !isSpace(xml[i]!) && xml[i] !== ">" && xml[i] !== "/") i++
        attrs[attrName] = decodeXml(xml.slice(valStart, i))
      }
    }

    const node: XmlNode = { tag, attrs, children: [], text: "" }

    stack.at(-1)!.children.push(node)
    if (!selfClosing) stack.push(node)
  }

  return root.children
}

const prettySuiteName = (raw: string): string => {
  if (!raw.endsWith(".ts") && !raw.endsWith(".tsx")) return raw
  const base = basename(raw).replace(/\.spec\.tsx?$/, "")

  if (base === "baba") return "Core behavior"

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
  const rawBody = failureNode ? failureNode.text.replace(/^(?:\r?\n)+|(?:\r?\n)+$/g, "") : ""
  const body = rawBody.trim() ? rawBody : ""
  const failureText = failureNode ? [failureNode.attrs.message, body].filter(Boolean).join("\n") : undefined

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

/** Synthesizes a high-level human narrative sentence summarizing the baba's verified behavior. */
export function buildChecksNarrative(
  baba: string,
  counts: { total: number; passed: number; failed: number; skipped: number; assertions: number },
  suites: readonly CheckSuite[]
): string {
  if (counts.total === 0) return `No fast behavioral specs found for ${baba} yet.`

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
  baba: string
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
    narrative: buildChecksNarrative(baba, counts, suites),
  }
}

/** Finds all fast spec files (`*.spec.ts`/`*.spec.tsx`, excluding `*.whole.spec.*`) under a baba package. */
export function findBabaSpecs(babaDir: string): string[] {
  const specRoot = existsSync(join(babaDir, "spec")) ? join(babaDir, "spec") : babaDir
  const found: string[] = []
  const walk = (dir: string) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue
      const full = join(dir, entry.name)

      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && /\.spec\.tsx?$/.test(entry.name) && !/\.whole\.spec\.tsx?$/.test(entry.name)) {
        found.push(relative(babaDir, full))
      }
    }
  }

  walk(specRoot)

  return found
}

const CHECK_TIMEOUT_MS = 15_000
const KILL_GRACE_MS = 500
const inFlight = new Map<string, Promise<BabaChecks>>()

/** Signals the child's entire POSIX process group (`-pid`), falling back to `pid` where PGID signalling is unavailable. */
const signalGroup = (pid: number, signal: NodeJS.Signals) => {
  try {
    process.kill(-pid, signal)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
      try {
        process.kill(pid, signal)
      } catch {}
    }
  }
}

async function executeBabaChecks(babaDir: string, babaName: string, timeoutMs: number): Promise<BabaChecks> {
  const ranAt = Date.now()
  const specFiles = findBabaSpecs(babaDir)

  if (!specFiles.length) {
    return {
      baba: babaName,
      status: "empty",
      ranAt,
      durationMs: 0,
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      assertions: 0,
      specFiles: [],
      narrative: buildChecksNarrative(babaName, { total: 0, passed: 0, failed: 0, skipped: 0, assertions: 0 }, []),
      suites: [],
    }
  }

  const scratch = mkdtempSync(join(tmpdir(), "baba-checks-"))
  const reportFile = join(scratch, "junit.xml")
  const started = Date.now()

  try {
    const child = spawn(process.execPath, ["test", "--reporter=junit", "--reporter-outfile", reportFile, ...specFiles], {
      cwd: babaDir,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    })
    let stdout = ""
    let stderr = ""
    let timedOut = false
    let killTimer: ReturnType<typeof setTimeout> | undefined

    child.stdout?.setEncoding("utf8")
    child.stderr?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk
    })
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk
    })

    const timer = setTimeout(() => {
      timedOut = true
      if (child.pid) signalGroup(child.pid, "SIGTERM")
      killTimer = setTimeout(() => {
        if (child.pid && child.exitCode === null && child.signalCode === null) signalGroup(child.pid, "SIGKILL")
      }, KILL_GRACE_MS)
      killTimer.unref()
    }, timeoutMs)

    timer.unref()

    const exitCode = await new Promise<number | null>((done, fail) => {
      child.once("error", fail)
      child.once("close", (code) => done(code))
    }).finally(() => {
      clearTimeout(timer)
      if (killTimer) clearTimeout(killTimer)
    })

    const elapsed = Date.now() - started

    if (timedOut) {
      return {
        baba: babaName,
        status: "error",
        ranAt,
        durationMs: elapsed,
        total: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        assertions: 0,
        specFiles,
        narrative: `Checks timed out for ${babaName}.`,
        suites: [],
        error: `bun test timed out after ${timeoutMs}ms`,
      }
    }

    if (existsSync(reportFile)) {
      const xml = readFileSync(reportFile, "utf8")
      const parsed = parseJunitXml(xml, babaName)

      return {
        baba: babaName,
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
      baba: babaName,
      status: "error",
      ranAt,
      durationMs: elapsed,
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      assertions: 0,
      specFiles,
      narrative: `Checks failed to run for ${babaName}.`,
      suites: [],
      error: detail || `bun test exited with code ${exitCode ?? "null"}`,
    }
  } catch (error) {
    return {
      baba: babaName,
      status: "error",
      ranAt,
      durationMs: Date.now() - started,
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      assertions: 0,
      specFiles,
      narrative: `Checks failed to run for ${babaName}.`,
      suites: [],
      error: error instanceof Error ? error.message : String(error),
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/**
 * Runs a baba package's fast specs via `bun test --reporter=junit` and returns its live scenario tree & narrative.
 * Coalesces concurrent runs for the same baba so rapid requests never spawn duplicate `bun test` processes.
 */
export function runBabaChecks(babaDir: string, babaName: string, options?: { timeoutMs?: number }): Promise<BabaChecks> {
  const key = `${babaDir}\0${babaName}`
  const existing = inFlight.get(key)

  if (existing) return existing

  const run = executeBabaChecks(babaDir, babaName, options?.timeoutMs ?? CHECK_TIMEOUT_MS).finally(() => {
    if (inFlight.get(key) === run) inFlight.delete(key)
  })

  inFlight.set(key, run)

  return run
}
