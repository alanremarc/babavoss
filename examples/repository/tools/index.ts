// Repository tools share tracked working copies and application identities across clients.
import { tool, type Package } from "@voss/tools"

import { remote } from "./remote.ts"

const access = { cli: true, babas: ["promptware"], checkout: true }

export default {
  babas: {
    github: {
      title: "Repository pulse",
      detail: "GitHub",
      retain: true,
      observe: "deployment.runs",
      observeWhen: [
        { field: "issue", tool: "github.issues" },
        { field: "state", tool: "github.issues" },
        { field: "label", tool: "github.issues" },
        { field: "tab", equals: "issues", tool: "github.issues" },
      ],
    },
    promptware: {
      title: "Promptware",
      detail: "Project files",
      checkout: true,
      retain: true,
      observe: "promptware.files",
    },
  },
  tools: {
    ...remote,
    "deployment.workflows": tool(
      {
        description: "Read the three local workflow definitions.",
        cli: true,
        babas: ["github"],
        input: {},
        output: { record: "string" },
        source: {
          kind: "tracked",
          roots: [".github/workflows/ci.yml", ".github/workflows/site.yml", ".github/workflows/release.yml"],
          suffix: ".yml",
        },
      },
      (_, files) =>
        Object.fromEntries(Object.entries(files).map(([path, text]) => [path.split("/").pop()!.slice(0, -4), text]))
    ),
    "promptware.files": tool(
      {
        ...access,
        description: "Read tracked instruction and skill Markdown. Filter by exact file or literal text.",
        input: { file: "string?", q: "string?" },
        output: { record: "string" },
        source: { kind: "tracked", roots: ["AGENTS.md", "skills", "examples", ".agents/skills"], suffix: ".md" },
      },
      ({ file, q }, files) => {
        if (file === undefined && !q) return files
        const query = q?.toLowerCase()
        return Object.fromEntries(
          Object.entries(files).filter(
            ([path, text]) =>
              (file === undefined || path === file) && (!query || (path + "\n" + text).toLowerCase().includes(query))
          )
        )
      }
    ),
    "promptware.babas": tool(
      {
        ...access,
        description: "Group installed babas by owning SKILL.md, optionally for a single skill path.",
        input: { skill: "string?" },
        output: { record: { array: { fields: { id: "string", title: "string", path: "string" } } } },
        source: { kind: "directory" },
      },
      ({ skill }, apps) => {
        const bySkill: Record<string, { id: string; title: string; path: string }[]> = {}
        for (const { folder, id, title, path } of apps) {
          const owner = folder.split("/").slice(0, -2).join("/") + "/SKILL.md"
          if (skill === undefined || skill === owner) (bySkill[owner] ??= []).push({ id, title, path })
        }
        return bySkill
      }
    ),
  },
} satisfies Package
