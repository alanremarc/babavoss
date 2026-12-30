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
    "films.send": tool({
      description: "Send a film to the festival",
      consequence: { reaches: "The festival gets it at once.", costs: "The festival takes 20 euros." },
      babas: ["films"],
      input: { film: "string" },
      output: "boolean",
      source: { kind: "command", run: ["bun", "films.ts", "send"], write: true },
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
  const known: string | undefined = tools.films.send.consequence?.costs
  // @ts-expect-error A kind of consequence that does not exist.
  void tools.films.send.consequence?.warns
  return [known, state, films[0]?.due?.length, (await tools.films.count({ word: "dawn", max: 3 })).toFixed()]
}
