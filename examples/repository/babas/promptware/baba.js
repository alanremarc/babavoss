// Observe the same filtered set and line as the inspector, without opening it.
function observe(frame, files) {
  const attention = []
  const query = String(frame.q || "").toLowerCase()
  const matches = Object.keys(files).filter((path) => {
    const leaf = path.split("/").pop()
    const type = ["SKILL.md", "AGENTS.md"].includes(leaf) ? leaf : "ref"
    return (!frame.type || frame.type === type) && (path + "\n" + files[path]).toLowerCase().includes(query)
  })
  let title = matches.length + " matching documents"
  if (frame.file && !matches.includes(frame.file)) {
    attention.push({
      key: "missing",
      reason: "The selected file is missing or outside this filter",
      url: "/b/project/repository/promptware",
    })
  } else if (frame.file && frame.line) {
    const line = files[frame.file].split("\n")[Number(frame.line) - 1]
    if (line === undefined) {
      attention.push({
        key: "line",
        reason: "The selected line has disappeared",
        url: "/b/project/repository/promptware?file=" + encodeURIComponent(frame.file),
      })
    } else {
      title = frame.file + " · " + frame.line + " · " + (line.trim().slice(0, 120) || "blank line")
    }
  }
  return { title, attention }
}
