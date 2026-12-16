// The page's routes to a file: a path at a line, as a review's link to a finding names it, and a path escaped into an
// `/open/` route and read back. The page opens a file only by `opening`, so a name holding an escape opens as itself.

/**
 * A file's path with a line after it, as a review's link to a finding names it (`docs/DESIGN.md:22`); line 0 where none
 * is said. `baba` sends the colon encoded (`%3A`), and the route keeps it so.
 */
export const atLine = (path: string) => {
  const found = /^(.+)(?::|%3A)(\d+)$/i.exec(path)

  return found ? { path: found[1]!, line: Number(found[2]) } : { path, line: 0 }
}

/** A raw path or `at`, as the baba hands it out, escaped part by part: the page navigates only so, as the address bar holds it. */
export const escaped = (path: string) => path.split("/").map(encodeURIComponent).join("/")

/** A route's parts unescaped, back to the raw path; a part a hand-typed address leaves unescapable stays as typed. */
export const decoded = (parts: string[]) =>
  parts
    .map((part) => {
      try {
        return decodeURIComponent(part)
      } catch {
        return part
      }
    })
    .join("/")

/** The route that opens a raw path, at a line where one is said, escaped: every `/open/` route the page goes to is this. */
export const opening = (path: string, line?: number | string) => escaped(`/open/${path}${line ? `:${line}` : ""}`)
