// A package as another project writes it. It has to pass the type checker with voss.d.ts as its only help.
import { client } from "voss"
import { tool, type Package } from "@voss/tools"

const skill = {
  babas: { films: { title: "Films", watch: ["films.json"] } },
  tools: {
    "films.list": tool({
      description: "List the films",
      babas: ["films"],
      input: {},
      output: {
        array: { fields: { title: "string", state: { one: ["rough", "locked"] }, due: { nullable: "string" } } },
      },
      source: { kind: "command", run: ["bun", "films.ts"] },
    }),
    "films.count": tool(
      {
        description: "Count a word",
        input: { word: "string", max: "number?" },
        output: "number",
        source: { kind: "tracked", roots: ["films"], suffix: ".md" },
      },
      ({ word }, files) => Object.values(files).join("").split(word).length - 1
    ),
  },
} satisfies Package

const tools = client<typeof skill>()
export async function locked() {
  const films = await tools.films.list()
  const state: "rough" | "locked" | undefined = films[0]?.state
  // @ts-expect-error A state that the declaration does not name.
  films.filter((film) => film.state === "cut")
  // @ts-expect-error The word is required.
  void tools.films.count({})
  // @ts-expect-error There is no such tool.
  void tools.films.remove
  return [state, films[0]?.due?.length, (await tools.films.count({ word: "dawn", max: 3 })).toFixed()]
}
