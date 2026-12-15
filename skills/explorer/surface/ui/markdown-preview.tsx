// Rendered Markdown preview inside the kit's Content.Prose column: YAML frontmatter metadata header when present, then
// the body through the kit's Content.Markdown, its fenced code highlighted as the code view highlights it.
import { cn, Content } from "babavoss/kit"
import { highlightSnippet } from "./highlight.ts"

export type FrontmatterEntry = { key: string; value: string }

/** Splits optional leading YAML frontmatter (`--- ... ---`) from a Markdown document for clean preview display. */
export function splitFrontmatter(text: string): { entries: FrontmatterEntry[]; body: string } {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text)

  if (!match) return { entries: [], body: text }

  const entries: FrontmatterEntry[] = []

  for (const rawLine of match[1]!.split("\n")) {
    const trimmed = rawLine.trim()

    if (!trimmed || trimmed.startsWith("#")) continue
    const colon = trimmed.indexOf(":")

    if (colon <= 0) continue

    const key = trimmed.slice(0, colon).trim()
    const rawVal = trimmed.slice(colon + 1).trim()
    const value =
      (rawVal.startsWith('"') && rawVal.endsWith('"')) || (rawVal.startsWith("'") && rawVal.endsWith("'"))
        ? rawVal.slice(1, -1)
        : rawVal

    if (key && value) entries.push({ key, value })
  }

  return { entries, body: text.slice(match[0].length) }
}

export function MarkdownPreview({
  name,
  relPath,
  lines,
  sizeLabel,
  content,
}: {
  name: string
  relPath: string
  lines: number
  sizeLabel: string
  content: string
}) {
  const { entries, body } = splitFrontmatter(content)
  const titleFromFrontmatter = entries.find((e) => e.key === "name" || e.key === "title")?.value
  const descriptionFromFrontmatter = entries.find((e) => e.key === "description")?.value
  const extraEntries = entries.filter((e) => e.key !== "name" && e.key !== "title" && e.key !== "description")

  return (
    <Content.Prose
      title={titleFromFrontmatter ?? name}
      aside={titleFromFrontmatter && titleFromFrontmatter !== name ? name : undefined}
      meta={
        <>
          <span className="font-mono">{relPath}</span>
          <span>
            {lines.toLocaleString()} {lines === 1 ? "line" : "lines"}
          </span>
          <span>{sizeLabel}</span>
        </>
      }
    >
      {descriptionFromFrontmatter && <p className="text-body leading-relaxed text-muted-foreground">{descriptionFromFrontmatter}</p>}
      {extraEntries.length > 0 && (
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-meta text-muted-foreground">
          {extraEntries.map((entry) => (
            <div key={entry.key} className="flex items-baseline gap-1.5">
              <dt className="font-medium text-foreground/80">{entry.key}:</dt>
              <dd className="font-mono">{entry.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <Content.Markdown text={body} highlight={highlightSnippet} className={cn(entries.length > 0 && "border-t pt-5")} />
    </Content.Prose>
  )
}
