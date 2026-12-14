// The front door as a service of the person's own: the unit a platform is given, and what installing and removing it runs.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { LABEL, UNIT, installService, removeService, unitOf } from "../../framework/tribe/src/unit.ts"

const made: string[] = []
const temporary = () => {
  const dir = mkdtempSync(join(tmpdir(), "baba-unit-"))

  made.push(dir)

  return dir
}
const given = (home: string, env: NodeJS.ProcessEnv = {}) => {
  return { home, bun: "/opt/bun/bin/bun", entry: "/opt/baba/front.ts", env: { PATH: "/usr/bin:/bin", ...env } }
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it("writes a systemd user unit that starts the front door at login and again only where it ends by a failure", () => {
  const unit = unitOf({ ...given("/home/pat"), platform: "linux" })!

  expect(unit.file).toBe(`/home/pat/.config/systemd/user/${UNIT}`)
  expect(unit.text).toContain('ExecStart="/opt/bun/bin/bun" "/opt/baba/front.ts"')
  expect(unit.text).toContain('Environment="BABAVOSS_SERVICE=1"')
  expect(unit.text).toContain('Environment="PATH=/usr/bin:/bin"')
  expect(unit.text).toContain("StandardError=append:/home/pat/.baba/front.log")
  expect(unit.text).toContain("Restart=on-failure")
  expect(unit.text).toContain("WantedBy=default.target")
  expect(unit.text).not.toContain("BABAVOSS_HOME")
  expect(unit.start.at(-1)).toEqual(["systemctl", "--user", "restart", UNIT])
  expect(unit.stop[0]).toEqual(["systemctl", "--user", "disable", "--now", UNIT])
})

it("carries a home, port and settings that are not the usual, and escapes what systemd would expand", () => {
  const unit = unitOf({
    ...given("/home/pat", { BABAVOSS_HOME: "/srv/baba", BABAVOSS_PORT: "9100", XDG_CONFIG_HOME: "/home/pat/cfg", PATH: "/weird %h/$bin" }),
    platform: "linux",
  })!

  expect(unit.file).toBe(`/home/pat/cfg/systemd/user/${UNIT}`)
  expect(unit.text).toContain('Environment="BABAVOSS_HOME=/srv/baba"')
  expect(unit.text).toContain('Environment="BABAVOSS_PORT=9100"')
  expect(unit.text).toContain('Environment="PATH=/weird %%h/$$bin"')
  expect(unit.text).toContain("StandardError=append:/srv/baba/front.log")
})

it("writes a launchd agent on macOS, kept alive only after a failure, and none on another platform", () => {
  const unit = unitOf({ ...given("/Users/pat"), platform: "darwin", uid: 501 })!

  expect(unit.file).toBe(`/Users/pat/Library/LaunchAgents/${LABEL}.plist`)
  expect(unit.text).toContain("<array><string>/opt/bun/bin/bun</string><string>/opt/baba/front.ts</string></array>")
  expect(unit.text).toContain("<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>")
  expect(unit.text).toContain("<key>BABAVOSS_SERVICE</key><string>1</string>")
  expect(unit.start).toEqual([["launchctl", "bootstrap", "gui/501", unit.file]])
  expect(unit.stop).toEqual([["launchctl", "bootout", `gui/501/${LABEL}`]])
  expect(unitOf({ ...given("/home/pat"), platform: "win32" })).toBeUndefined()
})

it("installs by writing the unit and running its start, says what the service manager refused, and removes it again", async () => {
  const home = temporary()
  const options = { ...given(home, { BABAVOSS_HOME: join(home, "baba"), BABAVOSS_PORT: "0" }), platform: "linux" as const }
  const ran: string[] = []

  const refusing = (argv: string[]) => (ran.push(argv.join(" ")), { status: argv.includes("enable") ? 1 : 0, stderr: "Failed to connect to bus" })

  await expect(installService(options, refusing)).rejects.toThrow(`systemctl --user enable ${UNIT} failed: Failed to connect to bus`)

  const file = join(home, ".config/systemd/user", UNIT)

  expect(readFileSync(file, "utf8")).toContain("ExecStart=")
  expect(ran).toEqual(["systemctl --user daemon-reload", `systemctl --user enable ${UNIT}`])
  ran.length = 0
  expect(removeService(options, (argv) => (ran.push(argv.join(" ")), { status: 0, stderr: "" }))).toEqual({ file })
  expect(ran).toEqual([`systemctl --user disable --now ${UNIT}`, "systemctl --user daemon-reload"])
  expect(existsSync(file)).toBe(false)
})

it("installs no service for a home that has no front door, or on a platform it writes none for", async () => {
  const home = temporary()

  const none = { ...given(home, { BABAVOSS_HOME: join(home, "baba"), BABAVOSS_PORT: "none" }), platform: "linux" as const }

  await expect(installService(none, () => ({ status: 0, stderr: "" }))).rejects.toThrow("this home has no front door")
  await expect(installService({ ...given(home), platform: "win32" }, () => ({ status: 0, stderr: "" }))).rejects.toThrow("no service is written on win32")
})
