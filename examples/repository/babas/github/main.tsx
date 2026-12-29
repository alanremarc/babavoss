// Repository pulse: where delivery stands, each revision with its runs, and the issues beside them.
import { Segmented, Page, Refresh, SearchField, field, mount, update, useFrame, useResource } from "@voss/baba"
import { tools } from "../../dist/client.ts"
import { Activity } from "./activity.tsx"
import { Issues } from "./issues.tsx"

export const repository = "alanremarc/babavoss"

function Repository() {
  const frame = useFrame()
  const issues = useResource(async () => (await tools.github.issues()).filter((i) => !i.pull_request))
  const history = useResource(async () => {
    const [commits, runs] = await Promise.all([tools.github.commits(), tools.deployment.runs()])
    return { commits, runs: runs.workflow_runs, read: Date.now() }
  })
  const face =
    field(frame, "tab") === "issues" || ["issue", "state", "label"].some((key) => field(frame, key))
      ? "issues"
      : "activity"
  const shown = face === "issues" ? issues : history
  const open = issues.data?.filter((i) => i.state === "open").length
  return (
    <Page
      id="project/repository/github"
      title="Repository pulse"
      context={repository}
      error={shown.error && "Couldn’t read GitHub. " + shown.error}
      faces={
        <Segmented
          label="Show"
          value={face}
          options={[
            { value: "activity", label: "Activity" },
            { value: "issues", label: "Issues" + (open ? " " + open : "") },
          ]}
          onChange={(next) =>
            update({
              ...Object.fromEntries(Object.keys(frame).map((key) => [key, null])),
              tab: next === "issues" ? next : null,
            })
          }
        />
      }
      controls={
        <>
          <SearchField
            placeholder={face === "issues" ? "Find an issue" : "Find a commit"}
            search={field(frame, "q")}
            onSearch={(q) =>
              update(
                { q: q || null, issue: null, commit: null, run: null, tab: face === "issues" ? "issues" : null },
                true
              )
            }
          />
          <Refresh
            busy={issues.busy || history.busy}
            onClick={() => {
              issues.refresh()
              history.refresh()
            }}
          />
        </>
      }
    >
      {face === "issues" ? <Issues frame={frame} {...issues} /> : <Activity frame={frame} {...history} />}
    </Page>
  )
}
mount(<Repository />)
