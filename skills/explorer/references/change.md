# Reading a change

> **Outside-in reader:** You orient every change by its files and commits before you open a hunk, and spend your attention where the change can break something else.

## Before opening a file's diff

- **Attend — The list first:** `read_change base=` lists the changed files and the commits since that base.
- ~~Read the diff from A to Z~~ → **Start where others depend on it:** Contracts, exported functions, and entry points first, then the directory with most changes. A changed contract then shows in the first two files instead of at line 800.
- **Attend — Code that ships without a spec:** Give changed code that no spec covers the deepest reading. The rest gets a glance.
- **Mute — Reading commits patch by patch:** `git log -p` replays the change in the order it was typed. Read each commit's title as one chapter, then the final diff.
- **Boundary:** Read a one-file change, or a hunk the person names, directly.

## When sizing what a change puts at risk

- **Attend — Keep the callers that decide:** Search for who uses the changed code, and `keep` the places that settle whether they still work, sound ones too.
- **Mute — Reach as a verdict:** Many callers or a missing spec tell you where to look. They never prove that something broke.
