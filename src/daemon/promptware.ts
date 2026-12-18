// Read-only filesystem scanner for Agent Skills (SKILL.md + references/*.md) feeding the Salience GFM microscope

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, join, relative, resolve, sep } from "node:path"
import {
  analyzePromptSkill,
  countLines,
  displayTitle,
  parseFrontmatter,
  toSlug,
  type AnalyzedSkill,
  type PromptDoc,
  type SkillDetailView,
  type SkillsView,
} from "../core/index.ts"

const MAX_DOC_BYTES = 256 * 1024

function isInside(root: string, target: string): boolean {
  return target === root || target.startsWith(`${root}${sep}`)
}

function readSafeDoc(realRoot: string, absFile: string, relLabel: string): PromptDoc | null {
  try {
    const realFile = realpathSync(absFile)

    if (!isInside(realRoot, realFile)) {
      return null
    }
    const info = statSync(realFile)

    if (!info.isFile() || info.size > MAX_DOC_BYTES) {
      return null
    }
    const text = readFileSync(realFile, "utf8")

    return { file: relLabel, lines: countLines(text), text }
  } catch {
    return null
  }
}

export function readSkillPromptDocs(skillDir: string): PromptDoc[] {
  let realRoot: string

  try {
    realRoot = realpathSync(skillDir)
    if (!statSync(realRoot).isDirectory()) {
      return []
    }
  } catch {
    return []
  }

  const docs: PromptDoc[] = []
  const rootDoc = readSafeDoc(realRoot, join(realRoot, "SKILL.md"), "SKILL.md")

  if (rootDoc) {
    docs.push(rootDoc)
  }

  const refsDir = join(realRoot, "references")

  if (existsSync(refsDir)) {
    try {
      const entries = readdirSync(refsDir, { withFileTypes: true })
        .filter((e) => (e.isFile() || e.isSymbolicLink()) && e.name.toLowerCase().endsWith(".md"))
        .sort((a, b) => a.name.localeCompare(b.name))

      for (const entry of entries) {
        const doc = readSafeDoc(realRoot, join(refsDir, entry.name), `references/${entry.name}`)

        if (doc) {
          docs.push(doc)
        }
      }
    } catch {
      // Ignore unreadable references dir
    }
  }

  return docs
}

function firstHeading(text: string): string | undefined {
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "")
  let inFence = false

  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()

    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) {
      continue
    }
    const match = /^#\s+(.+)$/.exec(line)

    if (match) {
      return match[1]!.trim()
    }
  }

  return undefined
}

export type PromptwareScope = "all" | "project" | "home"

export function scanPromptwareSkills(
  projectDir: string,
  extraHomeDir?: string,
  scope: PromptwareScope = "all",
): Map<string, AnalyzedSkill> {
  const absProject = resolve(projectDir)
  const roots: Array<{ dir: string; home: boolean }> = []

  if (scope === "all" || scope === "project") {
    roots.push(
      { dir: join(absProject, ".agents", "skills"), home: false },
      { dir: join(absProject, ".claude", "skills"), home: false },
      { dir: join(absProject, "skills"), home: false },
    )
  }

  if (scope === "all" || scope === "home") {
    if (extraHomeDir) {
      roots.push({ dir: extraHomeDir, home: true })
    }
    const home = homedir()
    roots.push(
      { dir: join(home, ".agents", "skills"), home: true },
      { dir: join(home, ".claude", "skills"), home: true },
    )
  }

  const found = new Map<string, AnalyzedSkill>()

  for (const root of roots) {
    if (!existsSync(root.dir)) {
      continue
    }

    let entries

    try {
      entries = readdirSync(root.dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      continue
    }

    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) {
        continue
      }
      const candidateDir = join(root.dir, entry.name)
      const docs = readSkillPromptDocs(candidateDir)

      if (docs.length === 0) {
        continue
      }

      const rootText = docs[0]?.text ?? ""
      const fm = parseFrontmatter(rootText)
      const slug = toSlug(fm.name ?? entry.name) || toSlug(entry.name)

      if (!slug || found.has(slug)) {
        continue
      }

      const title = firstHeading(rootText) ?? displayTitle(slug)
      const hasBaba = existsSync(join(candidateDir, "surface.json"))
      const relPath = root.home
        ? candidateDir.replace(homedir(), "~")
        : relative(absProject, candidateDir) || "."

      const analyzed = analyzePromptSkill({
        slug,
        title,
        path: relPath,
        home: root.home,
        hasBaba,
        files: docs,
      })

      found.set(slug, analyzed)
    }
  }

  return found
}

export function listPromptwareWorkspace(
  projectDir: string,
  extraHomeDir?: string,
  scope: PromptwareScope = "all",
): SkillsView {
  const map = scanPromptwareSkills(projectDir, extraHomeDir, scope)
  const skills = [...map.values()]
    .map((a) => a.summary)
    .sort((a, b) => Number(a.home) - Number(b.home) || a.slug.localeCompare(b.slug))

  return {
    title: scope === "home" ? "User skills" : "Skills",
    how: "Zoom into any skill to inspect its Salience GFM framings, cues, leaps, taste axes, and source.",
    project: scope === "home" ? "~" : basename(resolve(projectDir)) || "workspace",
    skills,
  }
}

export function getPromptwareSkillDetail(
  projectDir: string,
  slug: string,
  extraHomeDir?: string,
  scope: PromptwareScope = "all",
): SkillDetailView | null {
  const map = scanPromptwareSkills(projectDir, extraHomeDir, scope)

  return map.get(slug)?.detail ?? null
}
