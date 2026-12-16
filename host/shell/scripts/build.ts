// Builds a root's page or a single standalone baba's page:
//   bun build.ts UI_DIR OUT_DIR [--dev]
//   bun build.ts --baba UI_DIR OUT_DIR [BASE_PATH]   prints the files the page was made of, as JSON
import { buildBabaUi, buildUi } from "../../../core/baba/bundle.ts"

const raw = process.argv.slice(2)
const dev = raw.includes("--dev")
const args = raw.filter((arg) => arg !== "--dev")

if (args[0] === "--baba") {
  const [, ui, out, basePath] = args

  if (!ui || !out) {
    console.error("build --baba UI_DIR OUT_DIR [BASE_PATH]")
    process.exit(2)
  }
  console.log(JSON.stringify(await buildBabaUi(ui, out, basePath ?? "", { dev })))
} else {
  const [ui, out] = args

  if (!ui || !out) {
    console.error("build UI_DIR OUT_DIR [--dev]")
    process.exit(2)
  }
  await buildUi(ui, out, { dev })
}
