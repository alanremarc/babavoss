// Observe the framed issues, or whether the framed revisions and workflows were delivered.
function observe(frame, source) {
  const q = String(frame.q || "").toLowerCase()
  const text = (...parts) => parts.join(" ").toLowerCase().includes(q)
  if (Array.isArray(source)) {
    const matches = source.filter(
      (i) =>
        !i.pull_request &&
        (frame.state === "all" || !!frame.issue || i.state === (frame.state || "open")) &&
        (!frame.issue || String(i.number) === frame.issue) &&
        (!frame.label || i.labels.some((l) => l.name === frame.label)) &&
        text(i.title, i.number, ...i.labels.map((l) => l.name))
    )
    if (frame.issue && !matches.length) throw Error("Issue outside current sample")
    return {
      title: frame.issue ? "#" + matches[0].number + " " + matches[0].state : matches.length + " matching issues",
      attention: matches
        .filter((i) => i.state === "open")
        .slice(0, 5)
        .map((i) => ({
          key: String(i.number),
          reason: "#" + i.number + " · " + i.title,
          url: "./github?issue=" + i.number,
        })),
    }
  }
  const labels = { ci: "Checks", release: "Release", site: "Pages" }
  const outcome = (r) => r.conclusion || r.status
  const latest = new Map()
  for (const r of source.workflow_runs) {
    if (
      (!frame.run || String(r.id) === frame.run) &&
      (!frame.commit || r.head_sha === frame.commit) &&
      (!frame.result || outcome(r) === frame.result) &&
      text(r.display_title, r.head_branch, r.head_sha, r.run_number, r.name) &&
      !latest.has(r.path)
    )
      latest.set(r.path, r)
  }
  if (!latest.size) {
    if (frame.run) throw Error("Run outside current sample")
    return { title: "No matching runs", attention: [] }
  }
  const runs = [...latest.values()]
  const name = (r) => labels[r.path.replace(/^.*\/|\.yml$/g, "")] || r.name
  return {
    title: runs.map((r) => name(r) + " #" + r.run_number + " " + outcome(r).replaceAll("_", " ")).join(" · "),
    attention: runs
      .filter((r) => ["failure", "timed_out", "startup_failure"].includes(outcome(r)))
      .map((r) => ({
        key: r.path,
        reason: name(r) + " failed at " + r.head_sha.slice(0, 7),
        url: "./github?commit=" + r.head_sha + "&run=" + r.id,
      })),
  }
}
