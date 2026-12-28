# Commands of `babavoss`

`babavoss help` prints them all. This is what each group is for.

## Install and update

```text
curl -fsSL https://babavoss.org/install.sh | sh                       binary and login service
curl -fsSL https://babavoss.org/install.sh | sh -s -- --no-service    binary only: a daemon starts when needed and
                                                                      stops when idle. The person can turn the
                                                                      service on at http://127.0.0.1:7777/-/settings
babavoss update [--check]                                             new binary, and the daemon restarts on it
babavoss status | version                                             what runs, and where its data is
```

## Find and open

```text
babavoss list [--all]       sessions of this directory, or of all
babavoss skills             skills that can be started here
babavoss open [name]        the HUD, or one session, in the browser
```

## Several acts in one call

```text
babavoss -e "<name> …" -e "<name> …" --gen N    one after the other; stops at the first refusal and keeps what came before
```

A text with line breaks goes in as JSON: `babavoss <name> <action> --data '{"text":"…"}'`.

## Back, copy, move

```text
babavoss snapshots <name>            states saved before a reset, an undo, or a new version of the program
babavoss undo <name> [gen]           put one back, as a new gen
babavoss fork <name> [gen]           a copy that goes its own way
babavoss export <name>               the session as JSON
babavoss import [file|-]             a session from that JSON
```

## Put away and clear

```text
babavoss close <name>                off the person's lists until opened or changed; nothing is lost
babavoss reload <name>               the program starts anew on the same state
babavoss rm <name>                   deleted, and kept for 7 days
babavoss restore <name>              back from there
babavoss reset <name>                empty state
babavoss rename <name> <new>
```

## Another machine

`https://<host>/<name>` in place of a name, or `--host <url>`, with `--token <tok>` or `$BABAVOSS_TOKEN`. Its programs make no calls to files, commands or the network (`E_OFF`).

## What happened

```text
babavoss audit [--session <s>] [--skill <k>] [--kind <kind>] [--unnamed]    reads, acts, host calls, starts and stops
babavoss journal [--skill <k>] [--session <s>]                              notes agents left
babavoss <name|skill> journal "<text>"                                      leave one
```
