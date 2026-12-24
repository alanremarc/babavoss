---
name: canvas
description: >-
  Use when the person wants to think a question through spatially: lay out ideas as cards, group
  them by proximity, and connect them with labeled links. Start one with `babavoss new canvas`.
---

# canvas

Spatial card-and-link session shared by you (`babavoss` CLI) and the person (browser screen).

```text
START / RESUME   babavoss list --all                reuse matching canvas before creating a new one
                 babavoss new canvas                create canvas; share printed URL with the person
READ & DIFF      babavoss <name>                    read full view and current gen
                 babavoss <name> --since N          read stateless diff since gen N
MUTATE (CAS)     babavoss <name> add title="…" --gen N   act at gen N (`409` -> read diff first)
INSTALL BINARY   curl -fsSL https://babavoss.org/install.sh | sh   (if `babavoss` is not on PATH)
```
