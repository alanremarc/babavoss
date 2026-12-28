// Observe the selected issue or commit set from its corresponding GitHub sample.
function observe(frame, items) {
  const q = String(frame.q || "").toLowerCase()
  if (frame.tab === "commits") {
    const matches = items.filter((c) => {
      const by = c.author?.login || c.commit.author.name
      return (
        (!frame.commit || frame.commit === c.sha) &&
        (!frame.author || frame.author === by) &&
        (!frame.day || c.commit.committer.date.slice(0, 10) === frame.day) &&
        [c.sha, by, c.commit.message].join(" ").toLowerCase().includes(q)
      )
    })
    if (frame.commit && !matches.length) throw Error("Commit outside current sample")
    return {
      title: matches.length + " commits" + (matches.length ? " · " + matches[0].sha.slice(0, 7) : ""),
      attention: [],
    }
  }
  const matches = items.filter(
    (i) =>
      !i.pull_request &&
      (frame.state === "all" || i.state === (frame.state || "open")) &&
      (!frame.issue || String(i.number) === frame.issue) &&
      (!frame.label || i.labels.some((l) => l.name === frame.label)) &&
      [i.title, i.number, ...i.labels.map((l) => l.name)].join(" ").toLowerCase().includes(q)
  )
  if (frame.issue && !matches.length) throw Error("Issue outside current sample")
  return {
    title: matches.length + " matching issues",
    attention: matches
      .filter((i) => i.state === "open")
      .slice(0, 5)
      .map((i) => ({
        key: String(i.number),
        reason: "#" + i.number + " · " + i.title,
        url: "/b/project/repository/github?issue=" + i.number,
      })),
  }
}
