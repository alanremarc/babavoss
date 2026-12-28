# Baba Voss

**Voss is a personal browser for interactive views of work.** A baba is a web application for a person. Its URL describes the perspective, so an agent can offer a precise link and the person can refine it through direct interaction.

[Design](docs/DESIGN.md) · [Roadmap](ROADMAP.md) · [Authoring](skills/baba-writer/SKILL.md) · [UI conventions](skills/baba-ui/SKILL.md)

## Run this checkout

From the repository root with Go 1.27.5+ and Bun 1.4+ installed, run

```sh
bun install --frozen-lockfile
bun run build:player
./dist/voss serve
```

Open [the local HUD](http://127.0.0.1:7788/). Choose **Request access** and match the six digits on the page with the number in the desktop dialog. **Allow once** connects this browser session until you lock Voss or restart the host. **Always allow** remembers this browser for up to a year. **Lock** revokes its access. Deny any request you didn't start.

Linux uses Zenity on the host desktop. macOS uses the system dialog via AppleScript. Without a graphical desktop, expand **Use an access token** and run `./dist/voss token` privately in the same checkout. Keep the token out of chat and links.

`./dist/voss list` shows the installed babas. The process binds only to loopback. Stop it with Ctrl+C.

The default data directory is `.local/voss/`, ignored by Git. `BABAVOSS_DATA` selects a different directory and `BABAVOSS_PORT` selects the port. Use the same settings for each command. A port of zero selects an available port at startup. The printed origin then takes precedence over example links.

Choose the current view or press **Ctrl+K** or **⌘K** to open the picker. Search across pinned, recent and named views. Use the arrow keys and Enter to open a result. Escape clears a search, goes back or dismisses the picker.

The root address opens the picker. Choose a baba to browse its views. [Failed releases](http://127.0.0.1:7788/b/project/repository/deployment?result=failure) opens Deployment with failures selected. **Pin run** keeps a particular run in the URL. **Follow latest** returns to the newest match.

## Try a round trip

1. Open [Promptware](http://127.0.0.1:7788/b/project/repository/promptware?file=AGENTS.md). Choose a file and section, select a line, copy the link and reopen it in a fresh tab. The URL preserves the path and line. The inspector reads current working copies of tracked Markdown files.
2. Open [Repository pulse](http://127.0.0.1:7788/b/project/repository/github) or [Deployment](http://127.0.0.1:7788/b/project/repository/deployment?stage=release). In [Commits](http://127.0.0.1:7788/b/project/repository/github?tab=commits), select a day or contributor and open **Workflow runs** for any commit. Each run links back to its revision. The host uses read-only GitHub CLI requests for `alanremarc/babavoss`. These views require `gh` with repository access. Counts and runs are bounded samples. Local workflow definitions remain available when GitHub is offline.
3. Use the star to pin a view. Adjust it in the baba, then choose **Update pin** or **Pin as new**. The menu beside a pin can refresh its observation, show a reason for attention or unpin it.
4. [Asombro](http://127.0.0.1:7788/b/project/asombro/ideas) is a private local notebook. Choose a long unique passphrase and keep it somewhere safe. The first save creates the notebook. Filter by stage or tag. Use **Lock** when finished. Search, titles and drafts stay out of links and the HUD.

## Private data and recovery

The browser grant opens the HUD. The notebook has a separate passphrase. Browser Web Crypto derives a key with PBKDF2-SHA256 and encrypts the complete notebook using AES-GCM with a fresh nonce per save. Each explicit save creates an encrypted revision under `.local/voss/asombro/`. A simultaneous stale save is refused. Open **Revisions** for a read-only preview. **Restore notebook** requires confirmation and saves the restored contents as a new revision. Restoring applies to the whole notebook.

There is no off-device backup, password reset or automatic synchronization. Local revisions can recover accidental edits. They cannot recover a lost checkout, disk or key. Deleting ignored files, including with a Git clean that removes ignored files, can destroy this data. Run only trusted checkout code. The running page has access to the unlocked text.

## Build a baba

The standard stack is **React 19, TypeScript, Tailwind CSS 4, Radix UI and Lucide React**. The player and babas share the [same component sources](hud/baba.ts) and theme. The browser boundary stays small. Voss serves the SDK and the HTML entrypoint.

```sh
bun run new:baba examples/editorial/babas/explorer
bun run check
```

Edit the generated `main.tsx` and `views.json`. Rebuild one app with `bun run build:babas examples/editorial/babas/explorer` or all project apps with `bun run build:babas`. Restart the player after adding a folder. Reload after rebuilding a view. Commit the sources. Bun generates the ignored browser files under `assets/build/`.

See the [React starter](skills/baba-ui/assets/starter/main.tsx) and [authoring conventions](skills/baba-ui/references/conventions.md). Existing single-file HTML babas still work.

## Development

- Project applications live under `examples/<package>/babas/<name>/` or `skills/<package>/babas/<name>/`. Private applications live under `<data>/skills/<package>/babas/<name>/`. Rebuild after changing host or embedded HUD code.
- `bun run build && bun run test:go && bun run check && bun test` covers both binaries. `bun run test:player` exercises the new player with a disposable profile, local fixtures and a simulated desktop prompt. Set `CHROME` to a Chromium executable if needed. `LIVE_GITHUB=1 bun run test:player` also exercises authorized GitHub reads.
- The previous `babavoss` binary remains separately buildable with `bun run build:legacy`. Its `export <ref>` command emits a session as JSON. The new player never opens the old database. Moving a session's domain data to a resource requires an application-specific conversion. The published installer still targets the previous release.

[Changelog](CHANGELOG.md) · Apache 2.0
