# Baba Voss

**Voss is a personal browser for interactive views of work.** A baba is a web application for a person. Its URL describes the perspective, so an agent can offer a precise link and the person can refine it through direct interaction.

[Design](docs/DESIGN.md) · [Roadmap](ROADMAP.md) · [Authoring](skills/baba-writer/SKILL.md) · [UI conventions](skills/baba-ui/SKILL.md)

## Install with an agent

Give your agent the [voss-install skill](skills/voss-install/SKILL.md) and ask **“Install Baba Voss.”** The agent downloads the matching release, verifies its checksum, installs the player and user skills, registers login startup and returns a working HUD link. Approve your own browser on the desktop. Installation requires no Go, Bun or project checkout. Linux uses systemd and Zenity. macOS uses a per-user LaunchAgent.

The installer needs a release containing `voss-<os>-<arch>` and `checksums.txt`. The release also ships `voss-install.tar.gz` for agents without the skill. Before the first release, developers can run `bash scripts/package-voss.sh` after installing build dependencies and point `VOSS_RELEASE_DIR` at the resulting `dist/voss-release` directory. The existing website installer targets the legacy session software.

A fresh instance can be empty. Ask the agent to register a trusted project under a short scope like `atlas`, or to add a personal baba. `~/.local/bin/voss list` shows URLs from any directory. Each project supplies browser-ready applications. Registering a project does not grant the checkout-specific resource access used by the examples below.

Ask the same agent to update, diagnose or uninstall Voss. Personal data remains under `$XDG_DATA_HOME/voss` (default `~/.local/share/voss`) or `~/Library/Application Support/Voss`. Uninstall preserves this directory. The [installation contract](docs/design/installation.md) describes the boundaries.

## Optional local HTTPS

Ask your agent to **enable local HTTPS for Voss**. For a managed installation, [voss-install](skills/voss-install/references/https.md) can issue a leaf certificate with an already trusted mkcert authority or accept a dedicated certificate and private key. It checks trust and service identity before announcing the new URL. Trust installation is a separate decision and is never automatic.

The default second address is `https://voss.localhost:8443/`. The original HTTP address keeps working. Both are loopback-only. You approve the browser separately on each origin. Pins and work remain shared. `voss origin` and `voss list` prefer the configured HTTPS address. Renew the certificate before expiry or disable HTTPS to return to the original address.

For a development checkout, the [same configuration](docs/design/installation.md#optional-local-https) lives under the private data directory. Use a private `https/` directory (0700), the `address` file containing `voss.localhost:8443`, `cert.pem` and `key.pem` (0600). Run `./dist/voss check-https .local/voss/https` to validate the pair. Restart the checkout service and check browser trust independently. Keep the CA key outside Voss.

## Run this checkout

From the repository root with Go 1.27.5+ and Bun 1.4+ installed, run

```sh
bun install --frozen-lockfile
bun run build:player
./dist/voss serve
```

Open [the local HUD](http://127.0.0.1:7788/). Choose **Request access** and match the six digits on the page with the number in the desktop dialog. **Allow once** connects this browser session until you lock Voss or restart the host. **Always allow** remembers this browser for up to a year. **Lock** revokes its access. Deny any request you didn't start.

Linux uses Zenity on the host desktop. macOS uses the system dialog via AppleScript. Without a graphical desktop, choose **Use an access token** and run `./dist/voss token` privately in the same checkout. Keep the token out of chat and links.

`./dist/voss list` shows the installed babas. The process binds only to loopback. Stop it with Ctrl+C.

The default data directory is `.local/voss/`, ignored by Git. `BABAVOSS_DATA` selects a different directory and `BABAVOSS_PORT` selects the port. Use the same settings for each command. A port of zero selects an available port at startup. The printed origin then takes precedence over example links.

Click the floating avatar to switch between Home and the last baba. Hover over it or press **Ctrl+K** or **⌘K** to see every open view. Home starts with what needs attention, then pins, recent views and installed babas. Its search spans all of them, across projects. Use the arrow keys and Enter to open a result.

Drag the avatar or focus it and use the arrow keys to move it. Right-click the avatar or a view, or press **Shift+F10** for actions on it, including **Lock Voss**. An open baba stays loaded until you close it, unsaved edits included. Returning after 30 seconds refreshes older reads in place. Use **Refresh** for an immediate read.

The root opens the built-in Baba Voss application at `/`. Use **+** beside **Projects** to choose a trusted folder on the host desktop. Select a folder containing `skills/` or `examples/`, review its name and baba count, then choose **Add project**. The project is available immediately. Choose a project to see its babas, pins and recent views. Search long project lists by name. On narrow screens, tap the current project to switch. Open `/babavoss`, `/personal` or `/settings`. Each baba has a short link such as `/babavoss/promptware`. Settings shows the running version and checks GitHub for a compatible release. Choose a baba to open it, or the arrow on its row to browse its views.

## Try a round trip

1. Open [Promptware](http://127.0.0.1:7788/babavoss/promptware?file=AGENTS.md). Choose a file and section, select a line, copy the link and reopen it in a fresh tab. The URL preserves the path and line. The inspector reads current working copies of tracked Markdown files.
2. Open [Diagnostics](http://127.0.0.1:7788/babavoss/diagnostics). It starts with what keeps failing across agent threads. Open a problem to see where it happened, then a thread to see what else went wrong there. **Voss calls** lists every call.
3. Right-click the avatar and choose **Pin view**. Adjust the view in the baba, then update the pin or pin it as new. The menu beside a pin can refresh its observation, show a reason for attention or unpin it.

## Build a baba

The standard stack is **React 19, TypeScript, Tailwind CSS 4, Radix UI and Lucide React**. The player and babas share the [same component sources](hud/baba.ts) and theme. The browser boundary stays small. Voss serves the SDK and the HTML entrypoint.

```sh
bun run new:baba examples/editorial/babas/explorer
bun run check
```

Edit the generated `main.tsx` and `views.json`. Rebuild one app with `bun run build:babas examples/editorial/babas/explorer` or all project apps with `bun run build:babas`. Restart the player after adding a folder. Reload after rebuilding a view. Commit the sources. Bun generates the ignored browser files under `assets/build/`.

The default [levels](skills/baba-ui/assets/levels/main.tsx) layout shows one object per screen, in one column that fits beside a chat. For documents, run `bun run new:baba examples/editorial/babas/guide reader` to start with a [reader](skills/baba-ui/assets/reader/main.tsx) and a responsive outline. Append `inspector` for a permanent [list with details](skills/baba-ui/assets/starter/main.tsx). See the [layout guide](skills/baba-ui/references/patterns.md) and [authoring conventions](skills/baba-ui/references/conventions.md). Existing single-file HTML babas still work.

## Development

- Project applications live under `examples/<package>/babas/<name>/` or `skills/<package>/babas/<name>/`. The checkout also reads explicit project links under `<data>/projects/<scope>` on startup, just like an installed instance. Private applications live under `<data>/skills/<package>/babas/<name>/`. Rebuild after changing host or embedded HUD code.
- `bun run build && bun run test:go && bun run check && bun test` covers both binaries. `bun run test:player` exercises the new player with a disposable profile, local fixtures and a simulated desktop prompt. Set `CHROME` to a Chromium executable if needed. On Linux, `TEST_HTTPS=1 bun run test:player` uses OpenSSL and certutil to test with a disposable trust database.
- The previous `babavoss` binary remains separately buildable with `bun run build:legacy`. Its `export <ref>` command emits a session as JSON. The new player never opens the old database. Moving a session's domain data to a resource requires an application-specific conversion.

[Changelog](CHANGELOG.md) · Apache 2.0
