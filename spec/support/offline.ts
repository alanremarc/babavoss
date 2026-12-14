// Loaded before every spec: no spec asks the repository for the latest release, none reads or writes the person's
// settings, which are kept in a file of the specs' own instead, and none starts a front door. One that needs any sets its own.
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

process.env.BABAVOSS_LATEST ??= ""
process.env.BABAVOSS_SETTINGS ??= join(mkdtempSync(join(tmpdir(), "babavoss-settings-")), "settings.json")
// Nor does any read the machine's managed settings of a harness: Claude Code's are read from a folder of the specs' own.
process.env.BABAVOSS_MANAGED ??= mkdtempSync(join(tmpdir(), "babavoss-managed-"))
// And none starts a front door, least of all on the person's port: a spec whose home is its own names its port itself.
process.env.BABAVOSS_PORT ??= "none"
// `bun test --parallel` sets FORCE_COLOR=1 in workers; clear it so child CLI processes emit plain text.
delete process.env.FORCE_COLOR
