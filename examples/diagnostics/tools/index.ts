// Expose only invocation metadata. Retention changes require an independent grant.
import { tool, type Package } from "@voss/tools"

const access = { cli: true, babas: ["diagnostics"] }
const item = {
  fields: {
    ID: "string",
    Interface: "string",
    Caller: "string",
    Scope: "string",
    Operation: "string",
    Version: "string",
    Outcome: "string",
    Started: "string",
    DurationMS: "number",
  },
} as const
export default {
  babas: { diagnostics: { title: "Diagnostics", detail: "Tool history" } },
  tools: {
    "history.list": tool(
      {
        ...access,
        description: "Inspect recent tool calls, newest first. Filter by ID, operation, outcome or version prefix.",
        input: { id: "string?", operation: "string?", outcome: "string?", version: "string?" },
        output: { fields: { limit: "number", items: { array: item } } },
        source: { kind: "audit" },
      },
      ({ id, operation, outcome, version }, history) => ({
        limit: history.limit,
        items: history.items.filter(
          (i) =>
            (!id || id === i.ID) &&
            (!operation || operation === i.Operation) &&
            (!outcome || outcome === i.Outcome) &&
            (!version || i.Version.startsWith(version))
        ),
      })
    ),
    "history.retain": tool(
      {
        ...access,
        description: "Keep the latest 100–2000 calls in this scope. Older entries are removed immediately.",
        input: { limit: "number" },
        output: "number",
        source: { kind: "retention" },
      },
      ({ limit }) => limit
    ),
  },
} satisfies Package
