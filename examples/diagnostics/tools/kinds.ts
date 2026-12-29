// Sort a failed agent call by what went wrong. Voss matches these patterns, so commands and output never arrive here.
import type { ThreadEvent } from "@voss/tools"

interface Kind {
  id: string
  title: string
  /** Matched against the output, ignoring case, with ^ and $ at every line. */
  output?: string
  codes?: number[]
  /** Set when the kind fits only a harness's own tools, or only shell commands. */
  from?: "tool" | "shell"
  tool?: RegExp
}

// The first match wins, so what stopped the call comes before what its output happens to mention.
const kinds: Kind[] = [
  {
    id: "refused",
    title: "Refused by the harness",
    output:
      "safety check denied|^(?:error: )?blocked: |permission rule|permission to use|has been denied|doesn't want to proceed",
  },
  {
    id: "edit-mismatch",
    title: "Edit text didn't match the file",
    output: "target content not found|string to replace not found|no edits were applied",
  },
  {
    id: "edit-stale",
    title: "Edited a file without a fresh read",
    output: "modified since read|has not been read yet",
  },
  {
    id: "browser",
    title: "Browser step failed",
    tool: /preview_|claude-in-chrome/,
    output: "playwright|timeouterror: |waiting for (?:locator|selector)|net::err_",
  },
  {
    id: "timeout",
    title: "Command timed out or was stopped",
    codes: [-1, 124, 137, 143, 144],
    output: "timed out after|terminated by signal|^terminated\\b",
  },
  { id: "test-path", title: "Test path matched no files", output: "did not match any test files|no tests found!" },
  { id: "types", title: "Types didn't check", output: "error:? ts\\d|^found \\d+ errors? in" },
  {
    id: "tests",
    title: "Tests failed",
    output: "^\\s*[1-9]\\d* (?:fail|errors?)$|\\(fail\\)|^(?:--- )?fail\\b|assertionerror|checks failed",
  },
  { id: "go-build", title: "Go didn't build", output: "^(?:vet: )?\\S+\\.go:\\d+:\\d+: |^go: " },
  { id: "worktree", title: "Worktree couldn't be made", output: "cannot create worktree" },
  {
    id: "git",
    title: "Git refused",
    output: "^fatal: |^error: .*(?:index|commit|branch|pathspec|repository|merge|patch|ref)",
  },
  { id: "missing-path", title: "Path doesn't exist", from: "tool", output: "does not exist|not a readable|enoent" },
  {
    id: "missing-path",
    title: "Path doesn't exist",
    from: "shell",
    output: ": no such file or directory|enoent|filenotfounderror|cannot find module|module not found",
  },
  {
    id: "missing-program",
    title: "Program isn't installed",
    output: ": command not found|modulenotfounderror|no module named",
  },
  {
    id: "script",
    title: "One-off script broke",
    output:
      "traceback \\(most recent|(?:syntax|reference|type|range)error|unexpected (?:eof|token)|syntax error|jq: error|parse error|^bun v\\d",
  },
  {
    id: "port",
    title: "Local service didn't answer",
    codes: [7, 22, 35],
    output: "econnrefused|connection refused|did not respond|eaddrinuse|curl: \\(",
  },
  { id: "baba-refused", title: "A baba refused the call", output: "^refused: |\\b[1-9]\\d* refused\\b" },
  {
    id: "tool-input",
    title: "Tool called with wrong input",
    from: "tool",
    output: "invalid|validation|must be|required|unexpected|not a |unknown",
  },
]
const sign = (kind: Kind) => kind.id + (kind.from ? "-" + kind.from : "")

export const output: Record<string, string> = {
  ...Object.fromEntries(kinds.flatMap((kind) => (kind.output ? [[sign(kind), kind.output]] : []))),
  empty: "\\A\\s*(?:no output from the command\\.)?\\s*\\z",
}
// A script leaves with the code of its last statement. A lookup there tells nothing about the work before it.
export const command = {
  lookup:
    "(?:\\A|;|\\n|&&|\\|\\|)\\s*(?:!\\s*)?(?:which|command -v|ls|grep|rg|diff|cmp|test|\\[|pgrep|getent|find|cat|head|tail|git (?:check-ignore|diff|grep|show|log))\\b(?:[^;\\n&|]|>&|\\|[^|])*\\z",
}

/** Undefined when the call answered a question with "nothing". */
export function kindOf({ tool, code, signs }: ThreadEvent): string | undefined {
  if (!tool && code <= 1 && signs.includes("empty")) return undefined
  const kind = kinds.find(
    (k) =>
      (!k.from || (k.from === "tool") === !!tool) &&
      (signs.includes(sign(k)) || k.codes?.includes(code) || k.tool?.test(tool))
  )
  if (kind) return kind.id
  if (tool) return "other-tool"
  return signs.includes("lookup") ? undefined : "other-command"
}

const others: Record<string, string> = {
  stopped: "Stopped by you",
  "other-tool": "Other tool errors",
  "other-command": "Other command failures",
}
export function titleOf(id: string) {
  return kinds.find((kind) => kind.id === id)?.title ?? others[id] ?? id
}
