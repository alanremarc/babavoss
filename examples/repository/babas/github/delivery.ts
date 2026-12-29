// Join commits with the workflow runs of the same revision and tell where delivery stands.
export type Run = {
  id: number
  run_number: number
  name: string
  path: string
  display_title: string
  head_sha: string
  head_branch: string
  event: string
  created_at: string
  status: string
  conclusion: string
}
export type Commit = {
  sha: string
  author: { login: string }
  commit: { author: { name: string }; committer: { date: string }; message: string }
}
export type Change = {
  sha: string
  title: string
  body: string
  author: string
  at: string
  branch: string
  runs: Run[]
}

export const workflows = [
  { id: "ci", label: "Checks" },
  { id: "release", label: "Release" },
  { id: "site", label: "Pages" },
] as const

export const outcome = (run: Pick<Run, "status" | "conclusion">) => run.conclusion || run.status
export const hasFailed = (value: string) => ["failure", "timed_out", "startup_failure"].includes(value)
export const isRunning = (value: string) => ["queued", "in_progress", "waiting", "pending", "requested"].includes(value)
export const workflowOf = (run: Run) => workflows.find((w) => run.path === ".github/workflows/" + w.id + ".yml")
export const runTitle = (run: Run) => (workflowOf(run)?.label ?? run.name) + " #" + run.run_number

const newest = (a: { created_at: string }, b: { created_at: string }) =>
  Date.parse(b.created_at) - Date.parse(a.created_at)

/** A run outside the commit sample still stands for its revision, under the title GitHub gave it. */
export function changes(commits: readonly Commit[], runs: readonly Run[]): Change[] {
  const found = new Map<string, Change>()
  for (const { sha, author, commit } of commits) {
    const [title = "", ...body] = commit.message.split("\n")
    found.set(sha, {
      sha,
      title,
      body: body.join("\n").trim(),
      author: author.login || commit.author.name,
      at: commit.committer.date,
      branch: "",
      runs: [],
    })
  }
  for (const run of [...runs].sort(newest)) {
    let change = found.get(run.head_sha)
    if (!change) {
      change = { sha: run.head_sha, title: run.display_title, body: "", author: "", at: run.created_at, branch: "", runs: [] }
      found.set(run.head_sha, change)
    }
    change.branch ||= run.head_branch
    change.runs.push(run)
  }
  return [...found.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

/** The latest run of each workflow, and the last one that passed when the latest did not. */
export function delivery(runs: readonly Run[]) {
  const sorted = [...runs].sort(newest)
  return workflows.map((workflow) => {
    const own = sorted.filter((run) => workflowOf(run)?.id === workflow.id)
    const run = own[0]
    const passed = run && outcome(run) !== "success" ? own.find((r) => outcome(r) === "success") : undefined
    return { ...workflow, run, passed }
  })
}

/** One verdict for a revision. A failure outweighs a run that is still going. */
export function verdict(runs: readonly Run[]) {
  // Only the last attempt of a workflow counts.
  const last = new Map<string, Run>()
  for (const run of runs) if (!last.has(run.path)) last.set(run.path, run)
  const values = [...last.values()].map(outcome)
  if (!values.length) return ""
  return values.find(hasFailed) ?? values.find(isRunning) ?? (values.includes("success") ? "success" : values[0]!)
}

export function localDay(value: string | number) {
  const date = new Date(value)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-")
}
