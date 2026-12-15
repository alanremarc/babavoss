// Edit Mode's Promptware view: what the surface's agent reads, its skill's SKILL.md and references/*.md, rendered
// read-only beside a list of the files, each with its length in lines, since every line is paid for on each read.
import { useEffect, useState } from "react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { cn } from "../../kit/cn.ts"
import { Content } from "../../kit/layouts/content.tsx"
import type { PromptFile } from "../src/promptware.ts"

type Loaded = { files: PromptFile[] } | { error: string }

/** Splits a leading YAML frontmatter block from the body, so its keys show as facts above the text. */
export function fronted(text: string): { facts: [string, string][]; body: string } {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text)

  if (!match) return { facts: [], body: text }

  const facts = match[1]!.split("\n").flatMap((line): [string, string][] => {
    const colon = line.indexOf(":")

    return colon > 0 ? [[line.slice(0, colon).trim(), line.slice(colon + 1).trim().replace(/^(["'])(.*)\1$/, "$2")]] : []
  })

  return { facts, body: text.slice(match[0].length) }
}

export function Promptware({ surface }: { surface: string }) {
  const [loaded, setLoaded] = useState<Loaded>()
  const [chosen, setChosen] = useState("SKILL.md")

  useEffect(() => {
    let live = true

    setLoaded(undefined)
    void fetch(`/_/skill/${encodeURIComponent(surface)}`, { headers: { accept: "application/json" } })
      .then(async (res) => (await res.json()) as Loaded)
      .catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }))
      .then((next) => live && setLoaded(next))

    return () => {
      live = false
    }
  }, [surface])

  if (!loaded) return <Content.Empty>Reading the skill…</Content.Empty>
  if ("error" in loaded) return <Content.Error title="The skill could not be read" message={loaded.error} />
  if (!loaded.files.length) return <Content.Empty>This surface's skill has no SKILL.md or references.</Content.Empty>

  const file = loaded.files.find((f) => f.path === chosen) ?? loaded.files[0]!
  const { facts, body } = fronted(file.text)
  const total = loaded.files.reduce((sum, f) => sum + f.lines, 0)

  return (
    <div data-slot="promptware" className="flex min-h-0 min-w-0 flex-1">
      <nav aria-label="Skill files" className="flex w-52 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border/70 p-1.5">
        {loaded.files.map((f) => (
          <button
            key={f.path}
            type="button"
            aria-current={f === file ? "page" : undefined}
            onClick={() => setChosen(f.path)}
            className={cn(
              "flex cursor-pointer items-baseline justify-between gap-2 rounded px-2 py-1 text-left text-meta outline-none",
              "focus-visible:ring-2 focus-visible:ring-ring/60",
              f === file ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
            )}
          >
            <span className="truncate font-mono">{f.path}</span>
            <span className="shrink-0 tabular-nums">{f.lines}</span>
          </button>
        ))}
        <div className="mt-auto px-2 pt-2 text-badge text-muted-foreground tabular-nums">{total} lines in all</div>
      </nav>
      <Content.Prose title={file.path} meta={<span className="tabular-nums">{file.lines} lines</span>}>
        {facts.length > 0 && (
          <dl className="flex flex-col gap-1 rounded-md border border-border/70 bg-muted/40 p-2.5 text-meta">
            {facts.map(([key, value]) => (
              <div key={key} className="flex gap-2">
                <dt className="shrink-0 font-mono text-muted-foreground">{key}</dt>
                <dd className="min-w-0">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="promptware-markdown">
          <Markdown remarkPlugins={[remarkGfm]}>{body}</Markdown>
        </div>
      </Content.Prose>
    </div>
  )
}
