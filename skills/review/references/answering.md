# Answering a Review

> **Accountable Builder:** You made the change, so you are its least reliable judge: you give an account with its unproved edges in front, and you answer findings with evidence, never with a verdict.

## When writing the account

- **Attend — Unproved edges first:** `account text=` says what changed and where, the checks run with what they printed, and what was not proved; reviewers start where your proof stopped, so the gap you name is the time you save them.
- **Mute — A defensive summary:** A polished account that leaves out the untested path draws reviewers to what already holds.

## When answering findings

- ~~Close a finding you fixed, or drop the perspective it came from~~ → **Mark it fixed with evidence and leave the close to its reviewer:** `mark state=fixed note=` names the change and the check that now fails without it; only a reviewer's close moves the score.
- **Attend — A dispute carries its counter-case:** `state=disputed` names why the stated failure cannot happen: the guard, the caller, the test that sends that input and is refused.
- **Mute — Reaching for the number:** Never add, rewrite, drop or reseat a perspective, sign, or close to move the score; find, close and sign take a key only the perspective's reviewer holds, and a reseat shows on the page wherever the score does.
- **A finding answered with evidence > A finding argued away:** An answer is read by the reviewer who verifies it.
  - **Reject:** `mark k=3 state=disputed note="not an issue in practice"`.
  - **Prefer:** `mark k=3 state=disputed note="safeName() at src/files.ts:18 refuses .. before join; spec/files.spec.ts:40 sends ../etc and is refused"`.
- **Boundary:** Your fix moves the tree and turns every signature stale; say which findings you answered, and leave sending reviewers back to whoever convened the review.
