// Edit Mode's Promptware reader where the salience baba is not discovered: a skill's SKILL.md and references/*.md as
// Markdown, one file at a time, chosen from a menu in the content's header, its frontmatter shown as facts.
import { useEffect, useState } from "react"
import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from "../../../../ui/kit/components/dropdown-menu.tsx"
import { Header } from "../../../../ui/kit/layouts/bars.tsx"
import { Content } from "../../../../ui/kit/layouts/content.tsx"
import type { PromptFile } from "../../src/promptware.ts"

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

/** The reader over loaded files: the chosen one's facts and Markdown, the others a menu away in its header. */
export function PromptwareView({ files }: { files: PromptFile[] }) {
  const [chosen, setChosen] = useState("SKILL.md")

  if (!files.length) return <Content.Empty>This baba's skill has no SKILL.md or references.</Content.Empty>

  const file = files.find((f) => f.path === chosen) ?? files[0]!
  const { facts, body } = fronted(file.text)
  const title =
    files.length > 1 ? (
      <Header.Menu label={<span className="font-mono">{file.path}</span>} className="-ml-1.5 text-body text-foreground">
        <DropdownMenuRadioGroup value={file.path} onValueChange={setChosen}>
          {files.map((f) => (
            <DropdownMenuRadioItem key={f.path} value={f.path} className="font-mono">
              {f.path}
              <span className="ml-auto pl-3 text-muted-foreground tabular-nums">{f.lines}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </Header.Menu>
    ) : (
      <span className="font-mono">{file.path}</span>
    )

  return (
    <Content.Prose title={title} meta={<span className="tabular-nums">{file.lines} lines</span>}>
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
      <Content.Markdown text={body} />
    </Content.Prose>
  )
}

export function Promptware({ baba }: { baba: string }) {
  const [loaded, setLoaded] = useState<Loaded>()

  useEffect(() => {
    let live = true

    setLoaded(undefined)
    void fetch(`/_/skill/${encodeURIComponent(baba)}`, { headers: { accept: "application/json" } })
      .then(async (res) => (await res.json()) as Loaded)
      .catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }))
      .then((next) => live && setLoaded(next))

    return () => {
      live = false
    }
  }, [baba])

  if (!loaded) return <Content.Empty>Reading the skill…</Content.Empty>
  if ("error" in loaded) return <Content.Error title="The skill could not be read" message={loaded.error} />

  return <PromptwareView key={baba} files={loaded.files} />
}
