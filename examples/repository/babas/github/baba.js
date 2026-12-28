// Highlight open issues matching a saved search in the latest GitHub sample.
function observe(frame, items) {
  const issues = items.filter(
    (i) =>
      !i.pull_request &&
      i.state === "open" &&
      frame.state !== "closed" &&
      (!frame.issue || String(i.number) === frame.issue) &&
      [i.title, i.number, ...i.labels.map((l) => l.name)]
        .join(" ")
        .toLowerCase()
        .includes(String(frame.q || "").toLowerCase())
  )
  return {
    title: issues.length + " open issues in the sample",
    attention: issues
      .slice(0, 5)
      .map((i) => ({
        key: String(i.number),
        reason: "#" + i.number + " · " + i.title,
        url: "/b/project/repository/github?issue=" + i.number,
      })),
  }
}
