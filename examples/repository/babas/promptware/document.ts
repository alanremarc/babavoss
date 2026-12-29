// Index Markdown structure against the original one-based source lines.
import type { Nodes } from "mdast"
import { fromMarkdown } from "mdast-util-from-markdown"
import { toString } from "mdast-util-to-string"

export function destination(files: Record<string, string>, path: string, href: string) {
  if (!href || /^[a-z][\w+.-]*:|^[/\\]/i.test(href)) return
  try {
    const url = new URL(href, "https://checkout.invalid/" + path)
    const file = decodeURIComponent(url.pathname.slice(1))
    if (url.origin === "https://checkout.invalid" && Object.hasOwn(files, file)) return file
  } catch {
    // Invalid Markdown links stay readable as plain text.
  }
}

export function documentIndex(body: string) {
  const metadata = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n/.exec(body)
  const markdown = metadata ? metadata[0].replace(/[^\n]/g, "") + body.slice(metadata[0].length) : body
  const description = metadata?.[1]
    ?.match(/^description:\s*(?:[>|]-?\s*)?([^\n]+(?:\n[ \t]+[^\n]+)*)/m)?.[1]
    ?.replace(/\s+/g, " ")
  const headings: { line: number; title: string; nested: boolean }[] = []
  function visit(node: Nodes) {
    if (node.type === "heading" && node.position) {
      headings.push({ line: node.position.start.line, title: toString(node), nested: node.depth > 2 })
    }
    if ("children" in node) node.children.forEach(visit)
  }
  fromMarkdown(markdown).children.forEach(visit)
  return { markdown, description, headings }
}

// A tracked SKILL.md owns Markdown below its directory, even when opened directly.
export function library(files: Record<string, string>) {
  const roots = new Map<string, string>()
  for (const path of Object.keys(files)) {
    if (path.endsWith("/SKILL.md")) roots.set(path.slice(0, -"/SKILL.md".length), path)
  }
  const names = new Map<string, number>()
  for (const folder of roots.keys()) {
    const name = folder.split("/").at(-1)!
    names.set(name, (names.get(name) ?? 0) + 1)
  }
  const entries = Object.keys(files).map((path) => {
    const parts = path.split("/")
    const leaf = parts.pop()!
    while (parts.length && !roots.has(parts.join("/"))) parts.pop()
    const folder = parts.join("/")
    const owner = roots.get(folder)
    const name = parts.at(-1) ?? ""
    const skill = names.get(name) === 1 ? name : folder
    const type = leaf === "SKILL.md" || leaf === "AGENTS.md" ? leaf : "ref"
    let title = files[path]?.match(/^# +(.+)$/m)?.[1]?.replaceAll("`", "") ?? leaf.replace(/\.md$/, "")
    if (path === "AGENTS.md") title = "Project instructions"
    else if (owner === path) title = skill
    else if (type === "AGENTS.md") title = owner ? "Instructions" : path
    const label = owner && owner !== path ? skill + " / " + title : title
    return { path, owner, title, label, type, text: (path + "\n" + files[path]).toLowerCase() }
  })
  return entries.sort((a, b) => a.label.localeCompare(b.label))
}

export type DocumentEntry = ReturnType<typeof library>[number]
