// Content.Markdown: the kit's one way to draw Markdown. Its renderer is most of a page's code and draws only Markdown,
// so it loads apart, when Markdown first shows: until it is in, the text shows as written, muted, never a blank frame;
// where it cannot load, the text stays and the failure is said in place.
import { Component, Suspense, use, type ReactNode } from "react"
import { cn } from "../cn.ts"
import type { MarkdownProps } from "./markdown-render.tsx"

export type { MarkdownDensity, MarkdownProps } from "./markdown-render.tsx"

type Renderer = typeof import("./markdown-render.tsx")

/** React reads a promise marked settled at once, so once the renderer is in, every later draw is synchronous. */
const tracked = (promise: Promise<Renderer>): Promise<Renderer> => {
  Object.assign(promise, { status: "pending" })
  promise.then(
    (value) => Object.assign(promise, { status: "fulfilled", value }),
    (reason: unknown) => Object.assign(promise, { status: "rejected", reason })
  )

  return promise
}

let renderer: Promise<Renderer> | undefined

/** Where the renderer's code is gone, the page was built before its surface's last build: a fresh page has it, so the page reloads, once a while. */
const loaded = (): Promise<Renderer> => {
  if (renderer && (renderer as { status?: string }).status !== "rejected") return renderer
  renderer = tracked(
    import("./markdown-render.tsx").catch((error: unknown) => {
      try {
        if (Date.now() - Number(sessionStorage.getItem("baba.reloadedForMarkdown") ?? 0) < 10_000) throw error
        sessionStorage.setItem("baba.reloadedForMarkdown", String(Date.now()))
      } catch {
        throw error
      }
      location.reload()

      return new Promise<never>(() => {})
    })
  )

  return renderer
}

function Rendered(props: MarkdownProps) {
  const { MarkdownBody } = use(loaded())

  return <MarkdownBody {...props} />
}

/** A run's words without its marks: `code`, *emphasis* and [a link](to) read as code, emphasis and a link; a snake_case name keeps its underscores. */
const words = (text: string) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*~]/g, "")

/** A run with no Markdown in it, which is most titles: drawn as it is, with no renderer to wait for. */
const plain = (text: string) => !/[`*_~[\]<\\]|https?:/.test(text)

/** The text as written: a block muted, a run as its words in the title's own colour, so a title never flickers grey. */
const Written = ({ text, inline, density = "prose", className }: MarkdownProps) =>
  inline ? (
    <span data-slot="markdown" className={cn("baba-markdown-inline", className)}>
      {words(text)}
    </span>
  ) : (
    <div data-slot="markdown" data-density={density} className={cn("baba-markdown whitespace-pre-wrap text-muted-foreground", className)}>
      {text}
    </div>
  )

class Failed extends Component<MarkdownProps & { children: ReactNode }, { reason?: string }> {
  state: { reason?: string } = {}

  static getDerivedStateFromError(error: unknown) {
    return { reason: error instanceof Error ? error.message : String(error) }
  }

  render() {
    const { children, ...props } = this.props

    if (this.state.reason === undefined) return children
    if (props.inline) return <Written {...props} />

    return (
      <div className="flex flex-col gap-2">
        <p role="alert" className="text-meta text-muted-foreground">
          The Markdown could not be drawn ({this.state.reason}); it shows as written. Reload the page to try again.
        </p>
        <Written {...props} />
      </div>
    )
  }
}

/** Markdown as prose (`density="note"` for a sticky note), or `inline` as one run of a title; `highlight` colours fenced code. */
export function ContentMarkdown(props: MarkdownProps) {
  if (props.inline && plain(props.text)) return <Written {...props} />

  return (
    <Failed {...props}>
      <Suspense fallback={<Written {...props} />}>
        <Rendered {...props} />
      </Suspense>
    </Failed>
  )
}

/** Fetches the renderer ahead, as a part that is about to show Markdown loads: it then draws at once, never as written. */
ContentMarkdown.load = () => void loaded().catch(() => {})
