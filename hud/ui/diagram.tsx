// A diagram from its description. Mermaid loads only for a view that shows one, and then only the kind it draws.
import { useEffect, useState } from "react"
import type { ComponentType } from "react"

export interface DiagramProps {
  /** What it shows, for a screen reader. */
  label: string
  /**
   * The description in Mermaid: a flowchart, sequence, state, class, entity relationship, Gantt, mind map, timeline, Git,
   * quadrant, Sankey, architecture or another of its kinds. In a flowchart or a state diagram `:::now`, `:::done`,
   * `:::ahead` and `:::bad` mark a node in the colors of the theme.
   */
  children: string
  /** Lets a flowchart run down instead of across, or across instead of down, where that makes it larger. */
  turn?: boolean
}
let View: ComponentType<DiagramProps> | undefined

/**
 * Takes the place it gets and shrinks to fit it. The wheel, a pinch or a double click goes in, a drag moves it. In a page
 * that scrolls the wheel needs Ctrl. A mistake in the description is said in its place.
 */
export function Diagram(props: DiagramProps) {
  const [failure, setFailure] = useState<Error>()
  const [, setLoaded] = useState(!!View)
  useEffect(() => {
    if (View) return
    import("./diagram-view.tsx").then((view) => {
      View = view.default
      setLoaded(true)
    }, setFailure)
  }, [])
  if (failure) throw failure
  return View ? <View {...props} /> : null
}
