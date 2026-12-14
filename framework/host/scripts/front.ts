// The front door's entry: starts this home's front door (src/front.ts) and stays, or ends at once where another process
// is it already. Started by the person's service manager (`baba service`) or by the first `baba` command.
import { homedir } from "node:os"
import { join } from "node:path"
import { startFront } from "../src/front.ts"

process.env.BABAVOSS_HOME ??= join(homedir(), ".baba")
if (!(await startFront())) process.exit(0)
