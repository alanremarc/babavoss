// Surface the selected or most recent failed run for one delivery stage.
function observe(frame, source) {
  const stage = frame.stage || "release"
  if (!["release", "ci", "site"].includes(stage)) throw Error("Unknown workflow")
  const run = source.workflow_runs.find(
    (r) =>
      r.path === ".github/workflows/" + stage + ".yml" &&
      (!frame.run || String(r.id) === frame.run) &&
      (!frame.result || (r.conclusion || r.status) === frame.result)
  )
  if (!run) throw Error("Run outside current sample")
  return {
    title: run.name + " #" + run.run_number + " · " + (run.conclusion || run.status),
    attention:
      run.conclusion === "failure"
        ? [
            {
              key: "failed",
              reason: run.name + " failed at " + run.head_sha.slice(0, 7),
              url: "/b/project/repository/deployment?stage=" + stage + "&run=" + run.id,
            },
          ]
        : [],
  }
}
