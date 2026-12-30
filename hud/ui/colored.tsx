// Colors for code. The highlighter loads only for a view that shows some.
import { useEffect, useMemo, useState } from "react"
import { coloredLines, languageOf } from "../core/colors.ts"
import type { Color, Part } from "../core/colors.ts"

type Highlight = (code: string, options: { language: string; ignoreIllegals: boolean }) => { value: string }
let highlight: Highlight | undefined
/** Above this the page would stand still for longer than colors are worth. */
const LIMIT = 400_000

/** The lines of a text with their colors, and without them until the highlighter is there. */
export function useColors(text: string, path = ""): Part[][] {
  const language = languageOf(path)
  const wanted = !!language && text.length < LIMIT
  const [ready, setReady] = useState(!!highlight)
  useEffect(() => {
    if (highlight || !wanted) return
    let current = true
    // Without colors the text is as readable, so a failure says nothing.
    import("highlight.js/lib/common").then(
      ({ default: library }) => {
        highlight = library.highlight as Highlight
        if (current) setReady(true)
      },
      () => {}
    )
    return () => {
      current = false
    }
  }, [wanted])
  return useMemo(() => {
    if (ready && wanted && highlight) {
      try {
        return coloredLines(highlight(text, { language, ignoreIllegals: true }).value)
      } catch {
        // A language that is not there leaves the text plain.
      }
    }
    return text.split("\n").map((line) => (line ? [{ text: line }] : []))
  }, [text, language, wanted, ready])
}

const looks: Record<Color, string> = {
  comment: "text-code-comment italic",
  keyword: "text-code-keyword",
  string: "text-code-string",
  number: "text-code-number",
  name: "text-code-name",
  type: "text-code-type",
}
export function Colored({ parts }: { parts?: readonly Part[] }) {
  if (!parts?.length) return null
  return parts.map(({ text, color }, i) =>
    color ? (
      <span key={i} className={looks[color]}>
        {text}
      </span>
    ) : (
      text
    )
  )
}
