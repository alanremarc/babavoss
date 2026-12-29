// The notebook document alone unlocks sealed snapshots and can append a revision.
import { tool, type Package } from "@voss/tools"

const envelope = { version: "number", salt: "string", nonce: "string", body: "string" } as const
export default {
  babas: { ideas: { title: "Asombro", detail: "Private notebook" } },
  tools: {
    "notebook.revision": tool(
      {
        description: "Get the latest local revision number without opening a note.",
        input: {},
        cli: true,
        output: "number",
        source: { kind: "revision" },
      },
      (_, revision) => revision
    ),
    "notebook.load": tool(
      {
        description: "Read the latest or a selected sealed revision.",
        babas: ["ideas"],
        input: { revision: "number?" },
        output: { fields: { revision: "number", data: { nullable: { fields: envelope } } } },
        source: { kind: "sealed" },
      },
      (_, snapshot) => snapshot
    ),
    "notebook.save": tool(
      {
        description: "Append a sealed revision if the previous revision is current.",
        babas: ["ideas"],
        input: { revision: "number", ...envelope },
        output: "number",
        source: { kind: "append" },
      },
      ({ revision }) => revision + 1
    ),
  },
} satisfies Package
