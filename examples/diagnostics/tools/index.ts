// Expose what went wrong and where, never commands or output. Each kind of evidence has its own grant.
import { tool, type Package } from "@voss/tools"
import { command, output } from "./kinds.ts"
import { review } from "./problems.ts"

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
  babas: { diagnostics: { title: "Diagnostics", detail: "How the work went" } },
  tools: {
    "threads.problems": tool(
      {
        ...access,
        description:
          "Group what failed in this project's agent threads, with the days and threads of each problem. Days: 1–90, default 30. Threads named per problem: default 12.",
        input: { days: "number?", problem: "string?", threads: "number?" },
        output: {
          fields: {
            days: {
              array: {
                fields: { day: "string", calls: "number", failed: "number", seconds: "number", compactions: "number" },
              },
            },
            problems: {
              array: {
                fields: {
                  id: "string",
                  title: "string",
                  calls: "number",
                  last: "string",
                  recent: "boolean",
                  days: { array: "number" },
                  spread: "number",
                  threads: {
                    array: {
                      fields: { id: "string", title: "string", harness: "string", calls: "number", last: "string" },
                    },
                  },
                },
              },
            },
            changes: { array: { fields: { hash: "string", day: "string", title: "string" } } },
          },
        },
        source: { kind: "threads", output, command },
      },
      ({ problem, threads }, history) => review(history, problem, threads)
    ),
    "notes.list": tool(
      {
        ...access,
        description: "Read the feedback notes agents left, newest first. Closed notes are included when asked.",
        input: { closed: "boolean?" },
        output: {
          array: {
            fields: {
              id: "string",
              at: "string",
              thread: "string",
              title: "string",
              text: "string",
              closed: "boolean",
            },
          },
        },
        source: { kind: "notes" },
      },
      ({ closed }, notes) =>
        notes
          .filter((n) => closed || !n.closed)
          .map(({ id, at, thread, title, text, closed }) => ({ id, at, thread, title, text, closed }))
    ),
    "notes.leave": tool(
      {
        cli: true,
        description: "Leave a feedback note of at most 600 characters about working in this project.",
        input: { text: "string", thread: "string?" },
        output: "boolean",
        source: { kind: "note" },
      },
      ({ text }) => text.trim().length > 0 && text.length <= 600
    ),
    "notes.close": tool(
      {
        ...access,
        description: "Close a feedback note that has been dealt with.",
        input: { id: "string" },
        output: "boolean",
        source: { kind: "close" },
      },
      ({ id }) => id.length > 0
    ),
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
        description: "Keep the latest 100–2000 calls in this scope.",
        consequence: { destroys: "Older calls are removed from the history at once." },
        input: { limit: "number" },
        output: "number",
        source: { kind: "retention" },
      },
      ({ limit }) => limit
    ),
  },
} satisfies Package
