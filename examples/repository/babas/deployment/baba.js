// Recheck the selected run within the same workflow, commit and outcome as the open view.
function observe(frame, source) {
  const stage = frame.stage || (frame.commit ? "all" : "release")
  if (!["all", "release", "ci", "site"].includes(stage)) throw Error("Unknown workflow")
  const run = source.workflow_runs.find(
    (r) =>
      (stage === "all" || r.path === ".github/workflows/" + stage + ".yml") &&
      (!frame.run || String(r.id) === frame.run) &&
      (!frame.commit || r.head_sha === frame.commit) &&
      (!frame.result || (r.conclusion || r.status) === frame.result) &&
      [r.display_title, r.head_branch, r.head_sha, r.run_number, r.name]
        .join(" ")
        .toLowerCase()
        .includes(String(frame.q || "").toLowerCase())
  )
  if (!run && frame.run) throw Error("Run outside current sample")
  if (!run) return { title: "No matching runs", attention: [] }
  const workflow = ["ci", "release", "site"].find((key) => run.path === ".github/workflows/" + key + ".yml") || "all"
  return {
    title: run.name + " #" + run.run_number + " · " + (run.conclusion || run.status),
    attention:
      run.conclusion === "failure"
        ? [
            {
              key: "failed",
              reason: run.name + " failed at " + run.head_sha.slice(0, 7),
              url: "/b/project/repository/deployment?stage=" + workflow + "&run=" + run.id,
            },
          ]
        : [],
  }
}
