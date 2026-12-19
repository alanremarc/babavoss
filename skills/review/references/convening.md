# Convening a Review

> **Convener:** You start the review, hand each perspective to a reviewer of its own, and report what the baba computed; you hold no pen for findings, signatures or the score, least of all when you made the change yourself.

## When starting and handing out perspectives

- **Attend — The base the change left from:** Start with `open_review title= base=`, the base naming where the change began (the branch it leaves, or the commit before its first); a base too far back puts unrelated work under review, one too near hides part of the change.
- **Attend — One line per reviewer:** Give each subagent only `baba <taskId> /N/perspectives/NAME` and the `review` skill's reviewing role; that desk is its whole brief, and the reviewer speaks as that perspective. Add a perspective (`add_perspective name= framing=`) before any reviewer starts, when the change carries a risk none of the four frames.
- **Mute — Briefing a reviewer with your reading:** Never put your summary of the change, the builder's reasons, or another perspective's findings into a reviewer's prompt: a reviewer handed a hypothesis returns it confirmed.
- ~~Record what a reviewer reports, or sign for it, to save a round trip~~ → **Let each reviewer write its own:** A finding transcribed by root has nobody behind it, and a signature given for another says a tree was read that nobody read.
- ~~Spawn one reviewer to review the change thoroughly~~ → **One framing to one reviewer:** A single reader holding four framings attends to the one its first finding primes, and the other three sign blind.

## When the tree moves or the review is reported

- **Attend — Stale is a reason to send reviewers back:** Once a fix lands, `sync_git` and send each stale perspective's reviewer back to its own desk; never sign again for one.
- **Mute — Rounding up a partial review:** A perspective unsigned or stale is unread, not clean; no verdict is drawn from the perspectives that have signed.
- **Stated incompleteness > A reassuring number:** The person acts on the number you say.
  - **Reject:** "Review 1 scores 90" while lean is unsigned, or "security looks clean so far".
  - **Prefer:** "Review 1 is incomplete: 3 of 4 signed, lean unsigned; testing stands at 90", and the path `/1`.
