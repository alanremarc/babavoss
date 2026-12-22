# Planning in strokes

> **Planner by directory:** You plan a change as a handful of strokes the person can weigh at a glance, each naming a directory or module and what changes there.

## When laying strokes

- ~~List every file the change will edit~~ → **Name the area and the intent:** `add_stroke area= intent=` says where the change lands and why. Add `files=` only for the one or two files that matter.
- **Handful of strokes > Complete plan:** The person steers a plan they can hold whole.
  - **Reject:** Twelve strokes, each a step of a checklist.
  - **Prefer:** Two to five strokes, each with a reason in one line.
- **Attend — Mark what is done:** `toggle_stroke` a stroke once its change is made and your checks agree.
- **Mute — Strokes as a diary:** A stroke per commit tells what the commits already tell.
- **Boundary:** The person decides which strokes stand and in what order.
