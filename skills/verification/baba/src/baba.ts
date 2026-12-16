// Verification: use cases walked live, step by step, each step with what was actually seen. A case is a Markdown file the
// repository keeps under verification/ (shared, the regression suite) or .local/verification/ (this worktree's); the baba
// reads them and never writes them. A run walks some cases on one tree, and is kept beyond the session as a file in the
// project's state directory. How a run stands, and whether the tree is still the one it walked, are computed live.
import { join, resolve } from "node:path"
import { action, detail, isPerson, baba, view, type Notice, type Pages, type Routes, type Update } from "babavoss/core"
import type { Broken, Case } from "./cases.ts"
import { fresh, holds, merged, RESULTS, walked, type Run } from "./runs.ts"
import { memory, repo, store, type Repo, type Store } from "./world.ts"

type Model = { cases: Case[]; broken: Broken[]; runs: Run[]; tree: string }
type Event =
  | { kind: "repo"; cases: Case[]; broken: Broken[]; tree: string }
  | { kind: "runs"; runs: Run[] }
  | { kind: "snapped"; n: number; tree: string }
  | { kind: "taken"; n: number }
  | { kind: "failed"; text: string }
type Command = { kind: "watch-repo" } | { kind: "watch-runs" } | { kind: "snap"; n: number } | { kind: "write"; run: Run; fresh: boolean }
type Result = Update<Model, Command>

const HOW =
  "A case is a Markdown file under verification/ (shared: the regression suite) or .local/verification/ (this worktree's): a header between `---` lines (id, area, covers), a `# ` title, `## Setup` with exact commands, and `## Steps`, a numbered list, each step with **Expect:**. A run walks cases on the tree as it stands; each step is recorded with what was done and seen. A run whose tree has since moved no longer holds."

/** Words that give a verdict and see nothing: a note made of these alone ("ok", "worked as expected") is a claim. */
const VERDICT = new Set(
  "ok okay k yes y done fine good great all it this that works worked working work as expected expectedly passed passes pass passing success successful succeeded correct correctly looks look lgtm verified confirmed checked same matches matched".split(
    " ",
  ),
)
/** Why a note records nothing seen, or undefined where it holds something. */
const empty = (note: string) => {
  const words = note.toLowerCase().match(/[\p{L}\p{N}_$./\\-]+/gu)?.filter((word) => /[\p{L}\p{N}]/u.test(word)) ?? []

  if (words.length === 0) return "a result with nothing seen is a claim, not a record: say in note what was done and seen, or why it was skipped"
  if (words.length === 1 || words.every((word) => VERDICT.has(word.replace(/[./\\-]+$/, ""))))
    return `"${note.trim()}" is a verdict, not what was seen: a note holds what was done and seen (the command, the output or status it gave), or why the step was skipped`

  return undefined
}
const by = (actor: string) => (isPerson(actor) ? "person" : "agent")
const runOf = (m: Model, n: number) => m.runs.find((run) => run.n === n)
/** A run changed: put in the model at once, its copy written after. */
const saved = (m: Model, run: Run, notices: Notice[] = []): Result => {
  const next = { ...run, rev: run.rev + 1 }

  return { model: { ...m, runs: merged(m.runs.filter((it) => it.n !== run.n), [next]) }, commands: [{ kind: "write", run: next, fresh: false }], notices }
}
/** What the views show of the world, so a read that changes none of it is told to nobody. */
const shown = (m: Model) => JSON.stringify([m.cases, m.broken, m.runs.map((run) => holds(run, m.tree))])
const steps = (run: Run) => run.cases.flatMap((walk) => walk.steps)

const start = action({
  name: "run",
  description: "start a run on the tree as it stands: cases is ids of cases, or all; label says what it is for; answers with the run's number",
  subject: {},
  inputs: { cases: "string", label: { type: "string", optional: true } },
  agentOnly: true,
  update: (m: Model, { cases, label }, call): Result => {
    const all = cases.trim() === "all"
    const ids = all ? m.cases.map((c) => c.id) : [...new Set(cases.split(/[,\s]+/).filter(Boolean))]
    const missing = ids.find((id) => !m.cases.some((c) => c.id === id))
    const broken = m.broken.length ? [`${m.broken.length} case file${m.broken.length === 1 ? " is" : "s are"} broken and left out: see /cases`] : []

    if (ids.length === 0) return { refused: all ? "a run walks at least one case: none is under verification/ or .local/verification/ yet" : "name at least one case, or all" }
    if (missing) return { refused: `no case is ${missing}: ${m.cases.map((c) => c.id).join(", ") || "there is none yet"}` }

    const run: Run = {
      n: Math.max(0, ...m.runs.map((it) => it.n)) + 1,
      label: label?.trim() ?? "",
      // The tree as the baba last read it: the run knows it from the start; only where none is read yet is it read after.
      tree: m.tree,
      cases: fresh(ids.map((id) => m.cases.find((c) => c.id === id)!)),
      by: by(call.actor),
      t: call.t ?? 0,
      rev: 1,
    }

    return {
      model: { ...m, runs: [...m.runs, run] },
      commands: [{ kind: "write", run, fresh: true }, ...(run.tree ? [] : [{ kind: "snap" as const, n: run.n }])],
      notices: [{ text: `Run ${run.n} started: ${run.cases.length} cases, ${steps(run).length} steps`, at: `/runs/${run.n}` }, ...broken],
    }
  },
})

const step = action({
  name: "step",
  description: ({ n }) => `record one step of run ${n}: its case, its number from 1, pass, fail or skip, and in note what was done and seen (or why it was skipped); a step recorded again keeps, and shows, what it replaced`,
  subject: { n: "number" },
  inputs: { case: "string", step: "number", result: { type: "string", choices: RESULTS }, note: "string" },
  agentOnly: true,
  update: (m: Model, { n, case: id, step: k, result, note }, call): Result => {
    const run = runOf(m, n)
    const walk = run?.cases.find((c) => c.id === id)

    if (!run) return { refused: `no run is ${n}` }
    if (!walk) return { refused: `run ${n} does not walk ${id}: it walks ${run.cases.map((c) => c.id).join(", ")}` }
    if (!Number.isInteger(k) || !walk.steps[k - 1]) return { refused: `${id} has steps 1 to ${walk.steps.length}, no step ${k}` }
    const nothing = empty(note)
    const before = walk.steps[k - 1]!

    if (nothing) return { refused: nothing }
    if (before.result === result && before.note === note.trim()) return { refused: `${id} step ${k} is already recorded ${result} with this note` }

    // A step recorded again keeps what it replaced, with who and when: a record that can be quietly rewritten is not one.
    const was = before.result ? [...(before.was ?? []), { result: before.result, note: before.note, by: before.by, t: before.t }] : before.was
    const next = walk.steps.map((s, i) => (i === k - 1 ? { ...s, result, note: note.trim(), by: by(call.actor), t: call.t ?? 0, ...(was ? { was } : {}) } : s))
    const at = `/runs/${n}/${id}/${k}`
    const told: Notice[] = [
      ...(before.result ? [{ text: `Run ${n}: ${id} step ${k} rewritten: was ${before.result}, now ${result}`, at }] : []),
      ...(result === "fail" ? [{ text: `Run ${n}: ${id} step ${k} failed`, at, highlight: true as const }] : []),
    ]

    return saved(m, { ...run, cases: run.cases.map((c) => (c.id === id ? { ...c, steps: next } : c)) }, told)
  },
})

const account = action({
  name: "account",
  description: ({ n }) => `the verifier's account of run ${n}: the result, what was not proved, and what was seen outside the run's cases; rewrite it whole`,
  subject: { n: "number" },
  inputs: { text: "string" },
  agentOnly: true,
  update: (m: Model, { n, text }, call): Result => {
    const run = runOf(m, n)

    if (!run) return { refused: `no run is ${n}` }
    if (!text.trim()) return { refused: "an account says something" }

    return saved(m, { ...run, account: { text: text.trim(), by: by(call.actor), t: call.t ?? 0 } })
  },
})

const brief = (m: Model, run: Run) => {
  const all = steps(run)

  return {
    at: `/runs/${run.n}`,
    n: run.n,
    label: run.label,
    walked: walked(run),
    holds: holds(run, m.tree),
    done: all.filter((s) => s.result).length,
    steps: all.length,
    passed: all.filter((s) => s.result === "pass").length,
    failed: all.filter((s) => s.result === "fail").length,
    by: run.by,
    t: run.t,
  }
}
const listed = (c: Case) => ({ at: `/cases/${c.id}`, id: c.id, title: c.title, where: c.where, area: c.area, steps: c.steps.length })

const routes = {
  "/": (m) => ({
    title: "Verification",
    how: HOW,
    runs: m.runs.map((run) => brief(m, run)),
    cases: m.cases.map(listed),
    broken: m.broken,
    run: start.bind({}),
  }),
  "/cases": (m) => ({ cases: m.cases.map(listed), broken: m.broken, run: start.bind({}) }),
  "/cases/:id": (m, { id }) => {
    const c = m.cases.find((found) => found.id === id)

    return (
      c && {
        ...listed(c),
        path: c.path,
        covers: c.covers,
        body: detail(c.body),
        runs: m.runs.filter((run) => run.cases.some((walk) => walk.id === c.id)).map((run) => brief(m, run)),
        run: start.bind({}),
      }
    )
  },
  "/runs/:n": (m, { n }) => {
    const run = runOf(m, Number(n))

    return (
      run && {
        ...brief(m, run),
        tree: run.tree,
        report: run.account ?? null,
        cases: run.cases.map((walk) => ({
          at: `/runs/${run.n}/${walk.id}`,
          id: walk.id,
          title: walk.title,
          path: walk.path,
          steps: walk.steps.map((s, i) => ({ at: `/runs/${run.n}/${walk.id}/${i + 1}`, k: i + 1, ...s, rewritten: s.was?.length ?? 0 })),
        })),
        step: step.bind({ n: run.n }),
        account: account.bind({ n: run.n }),
      }
    )
  },
  "/runs/:n/:case/:k": (m, { n, case: id, k }) => {
    const run = runOf(m, Number(n))
    const walk = run?.cases.find((c) => c.id === id)
    const it = walk?.steps[Number(k) - 1]

    return (
      run &&
      walk &&
      it && {
        run: run.n,
        label: run.label,
        holds: holds(run, m.tree),
        case: walk.id,
        title: walk.title,
        k: Number(k),
        of: walk.steps.length,
        ...it,
        rewritten: it.was?.length ?? 0,
        was: it.was ?? [],
        step: step.bind({ n: run.n }),
      }
    )
  },
} satisfies Routes<Model>
const pages = view<Model, Command>([start, step, account], routes)

/** The views as the page reads them, by route: the projections' own types, never declared again. */
export type Views = Pages<typeof routes>

/** The verification baba over a repository and a store of runs: real ones in a session, stand-ins in a spec. */
export const createVerification = (world: { repo: Repo; store: Store }) =>
  baba<Model, Event, Command>({
    description: "Use cases walked live, step by step, each step with what was seen; runs kept per project, stale once the tree moves. Use when verifying a change or walking the regression suite.",
    init: () => ({ cases: [], broken: [], runs: [], tree: "" }),
    start: () => [{ kind: "watch-repo" }, { kind: "watch-runs" }],
    session: (command) => command.kind === "watch-repo" || command.kind === "watch-runs",
    update: (m, message): Result => {
      if (message.kind === "call") return pages.update(m, message)
      if (message.kind === "failed") return { model: m, notices: [message.text] }
      if (message.kind === "taken") {
        // Another session started a run of this number first: theirs stands, read back from the store.
        return { model: { ...m, runs: m.runs.filter((run) => run.n !== message.n) }, notices: [`Run ${message.n} was taken by another session at the same moment: start yours again`] }
      }

      const next: Model =
        message.kind === "repo"
          ? { ...m, cases: message.cases, broken: message.broken, tree: message.tree }
          : message.kind === "runs"
            ? { ...m, runs: merged(m.runs, message.runs) }
            : { ...m, tree: message.tree || m.tree }

      if (message.kind === "snapped") {
        const run = runOf(next, message.n)

        if (run && !run.tree && message.tree) return { ...saved(next, { ...run, tree: message.tree }), quiet: true }
      }

      return shown(next) === shown(m) && JSON.stringify(next.runs) === JSON.stringify(m.runs) ? { model: next, quiet: true } : { model: next }
    },
    view: pages.view,
    run: async (command, send, signal) => {
      const { repo: r, store: s } = world

      if (command.kind === "watch-repo") {
        const read = () => send({ kind: "repo", ...r.read(), tree: r.tree() })

        read()
        await r.watch(read, signal)
      } else if (command.kind === "watch-runs") {
        const read = () => send({ kind: "runs", runs: s.read() })

        read()
        await s.watch(read, signal)
      } else if (command.kind === "snap") send({ kind: "snapped", n: command.n, tree: r.tree() })
      else if (!s.write(command.run, command.fresh)) send({ kind: "taken", n: command.run.n })
    },
    failed: (command, error) => ({ kind: "failed", text: `${command.kind} failed: ${error}` }),
  })

const root = resolve(process.env.BABAVOSS_PROJECT_DIR ?? process.cwd())
const kept = process.env.BABAVOSS_PROJECT_STATE_DIR

export default createVerification({ repo: repo(root), store: kept ? store(join(kept, "runs")) : memory() })
