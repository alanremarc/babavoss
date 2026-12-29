// Exercise the standalone player with disposable homes and simulated desktop supervisors.
import { testIdentity, unusedPort } from "../../scripts/test-https.ts"
import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const driver = resolve(import.meta.dir, "../../skills/voss-install/scripts/manage.sh")
const player = resolve(import.meta.dir, "../../dist/voss")

// Run a real server behind both supervisor interfaces without installing a login job.
const supervisor = `#!/bin/bash
set -eu
pid="$HOME/pid"
stop() {
  if [[ -f "$pid" ]]; then kill "$(cat "$pid")" 2>/dev/null || :; rm "$pid"; fi
}
start() {
  stop
  if [[ -e "$HOME/fail-next" ]]; then rm "$HOME/fail-next"; exit 1; fi
  "$HOME/.local/bin/voss" serve </dev/null >"$HOME/log" 2>&1 &
  echo "$!" >"$pid"
}
if [[ "$1" == --user ]]; then shift; fi
case "$1" in
  show-environment|daemon-reload|enable|is-active) ;;
  is-enabled) test -f "$pid" ;;
  show) if [[ "$4" == MainPID ]]; then cat "$pid"; fi ;;
  restart|bootstrap) start ;;
  disable|bootout) stop ;;
  print)
    case "$2" in
      gui/*/*) test -f "$pid"; echo "pid = $(cat "$pid")" ;;
      gui/*) ;;
    esac ;;
  *) exit 2 ;;
esac
`

for (const os of ["linux", "darwin"]) {
  test(`Voss lifecycle on ${os} preserves user data and rolls back a failed update`, () => {
    const home = mkdtempSync(join(tmpdir(), "voss & tests-"))
    const bin = join(home, "tools")
    const release = join(home, "release")
    const skills = join(home, ".agents/skills")
    const data = join(home, os === "linux" ? ".local/share/voss" : "Library/Application Support/Voss")
    const unit = join(
      home,
      os === "linux" ? ".config/systemd/user/voss.service" : "Library/LaunchAgents/org.babavoss.voss.plist"
    )
    const installed = join(home, ".local/bin/voss")
    const pid = join(home, "pid")
    const port = unusedPort()
    const env = {
      HOME: home,
      XDG_DATA_HOME: join(home, ".local/share"),
      XDG_CONFIG_HOME: join(home, ".config"),
      VOSS_PORT: port,
      VOSS_RELEASE_DIR: os === "linux" ? release : "",
      TEST_RELEASE: release,
      TEST_CURL: Bun.which("curl")!,
      PATH: bin + ":" + process.env.PATH,
      BABAVOSS_DATA: home,
      BABAVOSS_PORT: "0",
    }
    const asset = "voss-" + os + (os === "darwin" ? "-arm64" : "-amd64")
    const file = join(release, asset)
    const write = (p: string, text: string) => writeFileSync(p, text, { mode: 0o700 })
    const read = (p: string) => readFileSync(p, "utf8")
    const checksums = () => {
      const digest = createHash("sha256").update(readFileSync(file)).digest("hex")
      write(join(release, "checksums.txt"), digest + "  " + asset + "\n")
    }
    const run = (args: string[], success = true) => {
      const result = Bun.spawnSync(args, { cwd: home, env, timeout: 25000 })
      if ((result.exitCode === 0) !== success)
        throw Error(result.stderr.toString() + result.stdout.toString() + " " + args.join(" "))
      return result.stdout.toString() + result.stderr.toString()
    }
    const manage = (...args: string[]) => run(["bash", driver, ...args])
    try {
      mkdirSync(bin)
      mkdirSync(release)
      write(
        join(bin, "uname"),
        '#!/bin/sh\nif [ "$1" = -s ]; then echo ' +
          (os === "darwin" ? "Darwin" : "Linux") +
          "; else echo " +
          (os === "darwin" ? "arm64" : "x86_64") +
          "; fi\n"
      )
      for (const helper of ["zenity", "osascript"]) write(join(bin, helper), "#!/bin/sh\nexit 1\n")
      for (const helper of ["systemctl", "launchctl"]) write(join(bin, helper), supervisor)
      // Simulate GitHub transport for one platform, keeping the loopback health probes real.
      write(
        join(bin, "curl"),
        `#!/bin/bash
set -eu
if [[ "$2" == --noproxy ]]; then exec "$TEST_CURL" "$@"; fi
while [[ "$1" != -o ]]; do shift; done
case "$3" in
  https://github.com/alanremarc/babavoss/releases/latest/download/*) cp "$TEST_RELEASE/\${3##*/}" "$2" ;;
  *) exit 2 ;;
esac
`
      )
      copyFileSync(player, file)
      write(join(release, "checksums.txt"), "0".repeat(64) + "  " + asset + "\n")
      expect(run(["bash", driver, "install"], false)).toContain("Checksum mismatch")
      expect(existsSync(installed)).toBe(false)
      checksums()
      mkdirSync(join(skills, "baba-ui"), { recursive: true })
      expect(run(["bash", driver, "install"], false)).toContain("Skill already exists")
      rmSync(join(skills, "baba-ui"), { recursive: true })
      expect(manage("install")).toContain("http://127.0.0.1:" + port + "/")
      expect(read(unit)).toContain(os === "linux" ? "Restart=on-failure" : "SuccessfulExit")
      if (os === "darwin") expect(read(unit)).toContain("&amp;")
      for (const name of ["voss-install", "voss", "baba-ui", "baba-writer", "skill-writer"])
        expect(existsSync(join(skills, name, "SKILL.md"))).toBe(true)
      const first = read(pid)
      manage("install")
      expect(read(pid)).toBe(first)
      const localDriver = join(skills, "voss-install/scripts/manage.sh")
      expect(run(["bash", localDriver, "diagnose"])).toContain("running")
      expect(run([installed, "list"]).trim().split("\n")).toEqual([`http://127.0.0.1:${port}/\tBaba Voss`])
      const project = join(home, "my books")
      const demo = join(project, "skills/editor/babas/documents")
      mkdirSync(demo, { recursive: true })
      copyFileSync(join(skills, "baba-ui/assets/starter/index.html"), join(demo, "index.html"))
      for (const layout of ["levels", "starter", "reader"]) {
        for (const file of ["main.tsx", "index.html", "views.json", "assets/build/app.js", "assets/build/app.css"])
          expect(existsSync(join(skills, "baba-ui/assets", layout, file))).toBe(true)
      }
      manage("add", "atlas", project)
      expect(run([installed, "list"])).toContain("/atlas/documents")
      expect(run(["bash", driver, "add", "personal", project], false)).toContain("unique project scope")
      manage("remove", "atlas")
      expect(existsSync(join(demo, "index.html"))).toBe(true)
      expect(run([installed, "list"]).trim().split("\n")).toEqual([`http://127.0.0.1:${port}/\tBaba Voss`])
      const personal = join(data, "skills/personal/babas/page")
      mkdirSync(personal, { recursive: true })
      write(join(personal, "index.html"), "<title>Page</title>")
      manage("restart")
      expect(run([installed, "list"])).toContain("/personal/page")
      const prior = run([installed, "version"])
      const { ca, cert, key } = testIdentity(join(home, "credentials"))
      const tlsPort = unusedPort()
      Object.assign(env, { VOSS_HTTPS_PORT: tlsPort, CURL_CA_BUNDLE: ca, VOSS_HTTPS_HOST: "external.example" })
      expect(run(["bash", localDriver, "https", "enable", cert, key], false)).toContain("under .localhost")
      Object.assign(env, { VOSS_HTTPS_HOST: "other.localhost" })
      expect(run(["bash", localDriver, "https", "enable", cert, key], false)).toContain("other.localhost")
      Object.assign(env, { VOSS_HTTPS_HOST: "voss.localhost" })
      const preferred = "https://voss.localhost:" + tlsPort
      const occupied = Bun.listen({
        hostname: "127.0.0.1",
        port: 0,
        socket: {
          data() {},
          open(socket) {
            socket.end()
          },
        },
      })
      try {
        Object.assign(env, { VOSS_HTTPS_PORT: String(occupied.port) })
        expect(run(["bash", localDriver, "https", "enable", cert, key], false)).toContain("Restoring")
        expect(manage("diagnose")).toContain("http://127.0.0.1:" + port)
      } finally {
        occupied.stop(true)
        Object.assign(env, { VOSS_HTTPS_PORT: tlsPort })
      }
      expect(manage("https", "enable", cert, key)).toContain(preferred)
      expect(manage("diagnose")).toContain(preferred)
      expect(run([installed, "list"])).toContain(preferred + "/personal/")
      expect(manage("https", "renew", cert, key)).toContain(preferred)
      const untrusted = testIdentity(join(home, "untrusted"))
      expect(run(["bash", localDriver, "https", "renew", untrusted.cert, untrusted.key], false)).toContain("Restoring")
      expect(manage("diagnose")).toContain(preferred)
      write(file, '#!/bin/bash\nif [[ "$1" == version ]]; then echo 9.9.9; else exec "$TEST_PLAYER" "$@"; fi\n')
      Object.assign(env, { TEST_PLAYER: player })
      checksums()
      write(join(home, "fail-next"), "")
      expect(run(["bash", localDriver, "update"], false)).toContain("Rolling back")
      expect(run([installed, "version"])).toBe(prior)
      manage("diagnose")
      expect(run(["bash", localDriver, "update"])).toContain("9.9.9")
      expect(manage("diagnose")).toContain(preferred)
      expect(manage("https", "disable")).toContain("http://127.0.0.1:" + port)
      expect(existsSync(join(data, "https"))).toBe(false)
      expect(existsSync(key)).toBe(true)
      write(unit, "User edited service")
      expect(run(["bash", localDriver, "uninstall"], false)).toContain("edited service")
      expect(read(unit)).toBe("User edited service")
      copyFileSync(join(data, "runtime/current/service"), unit)
      expect(run(["bash", localDriver, "uninstall"])).toContain("Personal data remains")
      for (const path of [installed, unit, pid, join(skills, "baba-ui")]) expect(existsSync(path)).toBe(false)
      expect(existsSync(join(personal, "index.html"))).toBe(true)
      expect(existsSync(join(data, "voss.sqlite"))).toBe(true)
    } finally {
      if (existsSync(pid))
        try {
          process.kill(Number(read(pid)))
        } catch {}
      rmSync(home, { recursive: true, force: true })
    }
  }, 60000)
}
