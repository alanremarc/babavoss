# Babavoss

Durable stateful **sessions** shared by you (browser UI, zero LLM turns) and 1..N coding agents (CLI / HTTP)—hosted in SQLite by the `babavoss` daemon and taught by the Babavoss Skill.

## Install

```sh
curl -fsSL https://babavoss.org/install.sh | sh
npx skills add alanremarc/babavoss -g
```

`install.sh` installs the static `babavoss` binary (macOS / Linux) and starts the local login daemon on `127.0.0.1:7777` (`babavoss update` upgrades in place; `babavoss open` opens the browser `⌘K` HUD).

## Architecture

```text
Binary + Skill     `babavoss` daemon, QuickJS VM, SQLite, HUD & CLI + code-free Babavoss Skill
Zero-SDK Skills    `babavoss types` emits babavoss.d.ts; any JS/UI stack builds to $BABAVOSS_DIST
One View, 1..N     Program projects once to browser screen and agent text (`--since N` diffs)
CAS Concurrency    Screen acts live; stale agent `--gen N` writes return `409` + intervening diff
SQLite + JSON      `~/.babavoss/state/babavoss.db` (WAL, 10 snapshots, FTS5) + `export` / `import`
Audited Host I/O   Path-confined `host.{fs,exec,net}` logged to SQLite (`/-/audit`)
```

[babavoss.org](https://babavoss.org) · [Babavoss Skill](skills/babavoss/SKILL.md) · [Canvas Example](examples/canvas) · [Design](docs/DESIGN.md) · [Changelog](CHANGELOG.md) · Apache 2.0
