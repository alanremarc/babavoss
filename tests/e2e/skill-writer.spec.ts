// End-to-end spec of a skill-writer session: it reads a skill on disk, sees it change, and writes an accepted proposal

import { describe, expect, it, setDefaultTimeout } from "bun:test"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { ViewResponse } from "../../hud/contracts/index.ts"
import { BUILT_SKILLS, SPEC_TIMEOUT_MS, useHosts } from "./support.ts"

setDefaultTimeout(SPEC_TIMEOUT_MS)

const makeHost = useHosts()

const SKILL =
  "---\nname: brew\ndescription: Use when the person wants coffee.\n---\n\n# brew\n\n> **Barista:** You make one cup.\n\n- **Mute — Speed:** It burns.\n"

describe("a skill-writer session", () => {
  it("follows a skill from no folder to an accepted change, and names every host call", async () => {
    const host = await makeHost({ distDir: BUILT_SKILLS })
    const folder = join(host.workdir, ".claude", "skills", "brew")

    await host.ok("new", "skill-writer", "--name", "brew")
    expect(await host.ok("brew", "folder", "path=.claude/skills/brew")).toContain("has no files yet")

    // Woken by the proposal below at the latest.
    const waiting = host.ok("wait", "brew", "--since", "1", "--timeout", "10s")

    await mkdir(join(folder, "references"), { recursive: true })
    await writeFile(join(folder, "references", "beans.md"), "# Beans\n")
    await writeFile(join(folder, "SKILL.md"), SKILL)
    expect(await host.ok("brew")).toContain("references/beans.md  freeform, 1 line, nothing leads to it")
    await host.ok(
      "brew",
      "propose",
      "--data",
      JSON.stringify({
        file: "SKILL.md",
        old: "It burns.",
        new: "It burns.\n- **The beans are new** → [beans.md](references/beans.md)",
        why: "lead to the beans",
      })
    )
    await waiting

    expect(await host.ok("brew", "accept", "id=p1")).toContain('opened from SKILL.md:11 "The beans are new"')
    expect(await readFile(join(folder, "SKILL.md"), "utf8")).toContain("[beans.md](references/beans.md)\n")
    expect((await host.json<ViewResponse>("brew")).view.facts).toMatchObject({ checks: [], proposals: [] })
    expect(await host.ok("audit", "--unnamed")).toContain("no events")
  })
})
