# Baba Voss

**Voss is a personal browser for interactive views of work.** A baba is a web application for a person. Its URL describes the perspective, so an agent can offer a precise link and the person can refine it through direct interaction.

[Design](docs/DESIGN.md) · [Roadmap](ROADMAP.md) · [Making babas](skills/babavoss/SKILL.md)

## Install with an agent

Give your agent the [voss-install skill](skills/voss-install/SKILL.md) and ask **“Install Baba Voss.”** The agent downloads the matching release, verifies its checksum, installs the player and user skills, registers login startup and returns a working HUD link. Approve your own browser on the desktop. Installation requires no Go, Bun or project checkout. Linux uses systemd and Zenity. macOS uses a per-user LaunchAgent.

The installer needs a release containing `voss-<os>-<arch>` and `checksums.txt`. The release also ships `voss-install.tar.gz` for agents without the skill. To install an unreleased build, developers can run `bash scripts/package-voss.sh` after installing build dependencies and point `VOSS_RELEASE_DIR` at the resulting `dist/voss-release` directory. The existing website installer targets the legacy session software.

A fresh instance can be empty. Ask the agent to register a trusted project under a short scope like `atlas`, or to add a personal baba. `~/.local/bin/voss list` shows URLs from any directory. Each project supplies browser-ready applications. Registering a project does not grant the checkout-specific resource access used by the examples below.

Ask the same agent to update, diagnose or uninstall Voss. Personal data remains under `$XDG_DATA_HOME/voss` (default `~/.local/share/voss`) or `~/Library/Application Support/Voss`. Uninstall preserves this directory. The [installation contract](docs/design/installation.md) describes the boundaries.

## Optional local HTTPS

Ask your agent to **enable local HTTPS for Voss**. For a managed installation, [voss-install](skills/voss-install/references/https.md) can issue a leaf certificate with an already trusted mkcert authority or accept a dedicated certificate and private key. It checks trust and service identity before announcing the new URL. Trust installation is a separate decision and is never automatic.

The default second address is `https://voss.localhost:8443/`. The HTTP address `http://voss.localhost:7788/` keeps working. Both are loopback-only. You approve the browser separately on each origin. Pins and work remain shared. `voss origin` and `voss list` prefer the configured HTTPS address. Renew the certificate before expiry or disable HTTPS to return to the HTTP address.

For a development checkout, the [same configuration](docs/design/installation.md#optional-local-https) lives under the private data directory. Use a private `https/` directory (0700), the `address` file containing `voss.localhost:8443`, `cert.pem` and `key.pem` (0600). Run `./dist/voss check-https .local/voss/https` to validate the pair. Restart the checkout service and check browser trust independently. Keep the CA key outside Voss.

## On your other devices

With Tailscale on both, a Voss that runs on Linux opens on your other computers and your phone. Ask your agent to **open Voss on my devices**, or run `voss tailnet on` and restart Voss. It prints one address for all of them. Your Tailscale login lets you in, so there is no number to compare. An agent on another of your machines runs the tools there with `voss --at <machine>`. [What this means](docs/design/installation.md#other-devices).

## Run this checkout

From the repository root with Go 1.27.5+ and Bun 1.4+ installed, run

```sh
bun install --frozen-lockfile
bun run build:player
./dist/voss serve
```

Open [the local HUD](http://voss.localhost:7788/). Choose **Request access** and match the six digits on the page with the number in the desktop dialog. **Allow once** connects this browser session until you lock Voss or restart the host. **Always allow** remembers this browser for up to a year. **Lock** revokes its access. Deny any request you didn't start.

Linux uses Zenity on the host desktop. macOS uses the system dialog via AppleScript. Without a graphical desktop, choose **Use an access token** and run `./dist/voss token` privately in the same checkout. Keep the token out of chat and links.

`./dist/voss list` shows the installed babas. The process binds only to loopback. Older links to `http://127.0.0.1:7788` lead to the new address. Stop it with Ctrl+C.

The default data directory is `.local/voss/`, ignored by Git. `BABAVOSS_DATA` selects a different directory and `BABAVOSS_PORT` selects the port. Use the same settings for each command. A port of zero selects an available port at startup. The printed origin then takes precedence over example links.

Hold the floating avatar, drag to an open view and release to switch to it. Drag it at once to move it. Click the avatar or press **Ctrl+K** or **⌘K** to keep the list open. Home starts with what needs attention, then pins, recent views and installed babas. Its search spans all of them, across projects. Use the arrow keys and Enter to open a result.

Right-click the avatar or a view, or press **Shift+F10** for actions on it, including **Lock Voss**. The arrow keys move the avatar while it has focus. An open baba stays loaded until you close it, unsaved edits included. Returning after 30 seconds refreshes older reads in place. Use **Refresh** for an immediate read.

The root opens the built-in Baba Voss application at `/`. Use **+** beside **Projects** to choose a trusted folder of the computer that Voss runs on. Select a folder containing `skills/`, `.agents/skills/` or `examples/`, review its name and baba count, then choose **Add project**. The project is available immediately. Choose a project to see its babas, pins and recent views. Search long project lists by name. On narrow screens, tap the current project to switch. Open `/babavoss`, `/personal` or `/settings`. Each baba has a short link such as `/babavoss/promptware`. Settings shows the running version and checks GitHub for a compatible release. Choose a baba to open it, or the arrow on its row to browse its views.

## Try a round trip

1. Open [Promptware](http://voss.localhost:7788/babavoss/promptware?file=AGENTS.md). Choose a file and section, select a line, copy the link and reopen it in a fresh tab. The URL preserves the path and line. The inspector reads current working copies of tracked Markdown files.
2. Open [Diagnostics](http://voss.localhost:7788/babavoss/diagnostics). It starts with what keeps failing across agent threads. Open a problem to see where it happened, then a thread to see what else went wrong there. **Voss calls** lists every call.
3. Right-click the avatar and choose **Pin view**. Adjust the view in the baba, then update the pin or pin it as new. The menu beside a pin can refresh its observation, show a reason for attention or unpin it.

## Build a baba

A baba is one React file. Voss compiles it when it opens and serves the framework it is made of, so there is nothing to install or build.

```sh
bun run new:baba examples/editorial/babas/explorer
bun run check
```

Edit the generated `main.tsx` and `views.json`, then reload. Restart the player once for a new packaged baba. The default [column](skills/babavoss/assets/column/main.tsx) layout shows one object at a time and fits beside a chat. Append `reader` for a [document reader](skills/babavoss/assets/reader/main.tsx).

[Design system](http://voss.localhost:7788/babavoss/design-system) shows every part running, with its code and its props. All of them are in one [type file](skills/babavoss/references/voss.d.ts). Own components, CSS and npm packages fit between the parts. A folder with an `index.html` is served as it is. See the [layout guide](skills/babavoss/references/patterns.md) and [authoring conventions](skills/babavoss/references/conventions.md).

For a throwaway, run `bun run new:baba .local/babas/glance`. This checkout ignores `.local/` in Git. Open `/babavoss/glance` or reload Home without restarting Voss. The [voss-face skill](skills/voss-face/SKILL.md) can use this space to show a perspective beside a conversation. Local babas have no tool grants and are visible to everyone with access to the instance. To keep one, review its contents, move its folder into `examples/<package>/babas/` and restart Voss. Its URL stays the same.

A static baba owns its layout. A dynamic baba takes its composition from the state an agent keeps for a thread. The [face of a thread](skills/voss-face/references/canvas.md) at `/babavoss/face?thread=example` follows `.local/threads/example/` as it changes. It can show an agenda, diagrams, readings and other babas beside each other. Voss removes that folder once T3 Code has deleted the thread. Search the HUD for `dynamic` or `static` to find each kind.

## Development

- Project applications live under `examples/<package>/babas/<name>/` or `skills/<package>/babas/<name>/`. The checkout also reads explicit project links under `<data>/projects/<scope>` on startup, just like an installed instance. Private applications live under `<data>/skills/<package>/babas/<name>/`. Rebuild after changing host or embedded HUD code.
- `bun run build && bun run test:go && bun run check && bun test` covers both binaries. `bun run test:player` exercises the new player with a disposable profile, local fixtures and a simulated desktop prompt. Set `CHROME` to a Chromium executable if needed. On Linux, `TEST_HTTPS=1 bun run test:player` uses OpenSSL and certutil to test with a disposable trust database.
- The previous `babavoss` binary remains separately buildable with `bun run build:legacy`. Its `export <ref>` command emits a session as JSON. The new player never opens the old database. Moving a session's domain data to a resource requires an application-specific conversion.

[Changelog](CHANGELOG.md) · Apache 2.0
