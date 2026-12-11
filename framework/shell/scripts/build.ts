// Builds a root's page or a single standalone surface's page:
//   bun build.ts UI_DIR OUT_DIR
//   bun build.ts --surface UI_DIR OUT_DIR [BASE_PATH]   prints the files the page was made of, as JSON
import { buildSurfaceUi, buildUi } from "../src/hosting.ts"

const args = process.argv.slice(2)

if (args[0] === "--surface") {
  const [, ui, out, basePath] = args

  if (!ui || !out) {
    console.error("build --surface UI_DIR OUT_DIR [BASE_PATH]")
    process.exit(2)
  }
  console.log(JSON.stringify(await buildSurfaceUi(ui, out, basePath ?? "")))
} else {
  const [ui, out] = args

  if (!ui || !out) {
    console.error("build UI_DIR OUT_DIR")
    process.exit(2)
  }
  await buildUi(ui, out)
}
