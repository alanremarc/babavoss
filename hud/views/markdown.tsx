// Markdown from anybody, drawn safely. Its parser loads only for a view that shows some.
import { useEffect, useState } from "react"
import type { ComponentType, ReactNode } from "react"

export interface MarkdownProps {
  children: string
  /** Draws a picture of the text by its address. Without it only its description shows, because a baba reaches no network. */
  picture?: (address: string, description: string) => ReactNode
  /**
   * What a link that is no web address does, such as opening a file by its path from the text. It stays plain text when
   * this returns nothing.
   */
  link?: (address: string) => (() => void) | undefined
  /** Draws a code block, or leaves it to the usual form by returning nothing. `info` is what follows the three backticks. */
  block?: (code: string, info: string) => ReactNode
}
let View: ComponentType<MarkdownProps> | undefined

/** Text written in Markdown, sized to stand in a `Section`. It runs no HTML, so it can come from anybody. */
export function Markdown(props: MarkdownProps) {
  const [failure, setFailure] = useState<Error>()
  const [, setLoaded] = useState(!!View)
  useEffect(() => {
    if (View) return
    import("./markdown-view.tsx").then((view) => {
      View = view.default
      setLoaded(true)
    }, setFailure)
  }, [])
  if (failure) throw failure
  return View ? <View {...props} /> : null
}
