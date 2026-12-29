// Fixed GitHub reads project only the data used by the repository views and observers.
import { tool } from "@voss/tools"

const read = (endpoint: string, baba = "github") => ({
  cli: true,
  babas: [baba],
  source: { kind: "github" as const, repo: "alanremarc/babavoss", endpoint },
})
type Row = Record<string, unknown>
const row = (value: unknown) => value as Row
const rows = (value: unknown) => value as Row[]
const text = (value: unknown) => (value ?? "") as string
const number = (value: unknown) => value as number
const outcome = { name: "string", status: "string", conclusion: "string" } as const
const step = { ...outcome, started_at: "string", completed_at: "string" } as const
const status = (r: Row) => ({ name: text(r.name), status: text(r.status), conclusion: text(r.conclusion) })
const timing = (r: Row) => ({ ...status(r), started_at: text(r.started_at), completed_at: text(r.completed_at) })

export const remote = {
  "github.repo": tool(
    {
      ...read(""),
      description: "Read star and fork counts.",
      input: {},
      output: { fields: { stargazers_count: "number", forks_count: "number" } },
    },
    (_, data) => ({
      stargazers_count: number(row(data).stargazers_count),
      forks_count: number(row(data).forks_count),
    })
  ),
  "github.issues": tool(
    {
      ...read("/issues?state=all&per_page=100"),
      description: "Read the latest 100 issues and pull requests with their labels.",
      input: {},
      output: {
        array: {
          fields: {
            number: "number",
            title: "string",
            state: "string",
            body: "string",
            comments: "number",
            created_at: "string",
            pull_request: "boolean",
            labels: { array: { fields: { name: "string" } } },
            user: { fields: { login: "string" } },
          },
        },
      },
    },
    (_, data) =>
      rows(data)
        .slice(0, 100)
        .map((i) => ({
          number: number(i.number),
          title: text(i.title),
          state: text(i.state),
          body: text(i.body),
          comments: number(i.comments),
          created_at: text(i.created_at),
          pull_request: !!i.pull_request,
          labels: rows(i.labels).map((l) => ({ name: text(l.name) })),
          user: { login: text(row(i.user)?.login) },
        }))
  ),
  "github.commits": tool(
    {
      ...read("/commits?per_page=100"),
      description: "Read up to 100 commits, including author, timestamp and message.",
      input: {},
      output: {
        array: {
          fields: {
            sha: "string",
            author: { fields: { login: "string" } },
            commit: {
              fields: {
                author: { fields: { name: "string" } },
                committer: { fields: { date: "string" } },
                message: "string",
              },
            },
          },
        },
      },
    },
    (_, data) =>
      rows(data)
        .slice(0, 100)
        .map((c) => {
          const commit = row(c.commit)
          return {
            sha: text(c.sha),
            author: { login: text(row(c.author)?.login) },
            commit: {
              author: { name: text(row(commit.author)?.name) },
              committer: { date: text(row(commit.committer)?.date) },
              message: text(commit.message),
            },
          }
        })
  ),
  "deployment.runs": tool(
    {
      ...read("/actions/runs?per_page=50", "deployment"),
      description: "Read up to 50 GitHub Actions runs.",
      input: {},
      output: {
        fields: {
          workflow_runs: {
            array: {
              fields: {
                ...outcome,
                id: "number",
                run_number: "number",
                path: "string",
                display_title: "string",
                head_sha: "string",
                head_branch: "string",
                event: "string",
                created_at: "string",
              },
            },
          },
        },
      },
    },
    (_, data) => ({
      workflow_runs: rows(row(data).workflow_runs)
        .slice(0, 50)
        .map((r) => ({
          ...status(r),
          id: number(r.id),
          run_number: number(r.run_number),
          path: text(r.path),
          display_title: text(r.display_title),
          head_sha: text(r.head_sha),
          head_branch: text(r.head_branch),
          event: text(r.event),
          created_at: text(r.created_at),
        })),
    })
  ),
  "deployment.jobs": tool(
    {
      ...read("/actions/runs/{id}/jobs", "deployment"),
      description: "Read jobs and steps for a workflow run.",
      input: { id: "number" },
      output: {
        fields: {
          jobs: {
            array: {
              fields: {
                ...step,
                id: "number",
                steps: { array: { fields: step } },
              },
            },
          },
        },
      },
    },
    (_, data) => ({
      jobs: rows(row(data).jobs).map((job) => ({
        ...timing(job),
        id: number(job.id),
        steps: rows(job.steps ?? []).map(timing),
      })),
    })
  ),
}
