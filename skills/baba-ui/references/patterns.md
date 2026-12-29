# Choosing a layout

Write one sentence with a real object and the next decision. “Find the instruction that rules out a release and send the relevant passage.” The reader needs to see surrounding paragraphs. “Find every failed release and inspect its first failed step.” Here the person moves between runs repeatedly. Both start with a list. Only the second needs a permanent inspector.

| What the person keeps doing | Start with | Preserve across actions |
| --- | --- | --- |
| Read, follow a reference, cite a passage | Reader | Document identity, section, source position |
| Triage many records | Inspector | Active row and list scroll |
| Monitor changing evidence | One page, what needs action first | Selected ID, last successful result |
| Write or revise one object | Reader with editing controls | Draft, selection, save state |
| Compare two revisions | One shared comparison table | Left and right IDs, corresponding rows |

## Choose a starting point

From the repository root, run **one** command with a fresh destination. Both create a complete example and build it.

```sh
bun run new:baba examples/editorial/babas/guide reader
bun run new:baba examples/editorial/babas/issues inspector
```

Replace the sample objects, title in index.html, named views and resource binding. Keep the existing layout until the working path shows a reason to change it. For an installed copy without build tools, see [conventions](conventions.md).

## Read and cite

Use the [reader starter](../assets/reader/main.tsx). The toolbar identifies the current document. Give its name the flexible space and reserve room for actions. In a narrow toolbar use a short unique name. Fifteen files might all be named SKILL.md.

- Pass a function to `Reader.navigation` that renders a `Collection`. Add a `SearchField` above it in a flex row when the list is long. Keep search state outside the panel.
- Put a `JumpList` inside a `pane` in `outline`. Each item has an id, title and optional nested flag. Use separate lists for sections and related documents. Omit the outline when neither is useful.
- Both panel functions receive `close`. Call it on a completed selection. It dismisses a compact dialog and leaves a desktop rail in place. Filtering inside a dialog keeps it open.
- Make the child a `pane flex-1` with an article inside. Aim for 60–80 characters per line, 14–16 px text and generous leading. Give the last paragraph space to scroll above the floating HUD.
- When Read and Source show the same work, use one `Segmented` control and the same selection. In Promptware, an outline click and a numbered line share a source coordinate. Scroll changes the outline highlight locally. Only an explicit choice adds a history entry.

For a passage below a heading, prefer a stable paragraph ID from the source. Provide a keyboard-accessible action beside the paragraph to select it. Keep the text selectable. Use a one-based line only when the file itself is the reference. Reopen the link against a changed document and show an unavailable target if the ID is gone.

Choose search scope from the question. “Which report?” can use titles and identifiers. “Where does it say that?” needs full text with visible matches. A public filter can replace the current URL entry while typing. Keep sensitive queries local. Clear the old passage when selecting another document.

Under 1120 px Contents moves into the toolbar. Under 800 px the collection follows. The document stays mounted. Try resizing with a paragraph selected, then returning through Back.

## Inspect and monitor

Use the [inspector starter](../assets/starter/main.tsx). Place filters in `Workspace.groups`, rows in `list`, and the selected object inside `Detail`. Let one identifier connect the list, URL and detail. Use a short title, one distinguishing attribute and an optional `Status`. Give a row a `heading` when a day or a state separates the list better than a filter would. Put the most frequent action in `DetailHeader`. Keep secondary actions in the row menu.

Pass `open` and `onBack` for a phone, where the list and the object take turns. Set `open` from an explicit selection. An object chosen by default leaves the list in front.

When filters are few, replace `Workspace` with a `Page` that holds a `Split`. Name the baba once in `title` and its source in `context`. Put two or three alternative lists in `faces` as a `Segmented` control. Diagnostics and Repository pulse are built this way.

For a changing feed, give “Latest” and an explicit ID different meanings. Latest may advance. A selected run stays fixed even if it leaves the sample. Show the previous result while refreshing the same resource. Test a new run arriving during inspection of a failure. When nothing is wrong, say so in one line and leave the space empty.

## Edit continuously

Start with Reader when changing documents is occasional. Use the toolbar for Save and a fixed-width state label. Put the actual editor in the central pane and optional properties in the outline. Keep the draft and revision above the panels. Closing a panel or refreshing evidence must leave the caret and unsaved content intact. Moving to another object saves the draft. A failed save keeps the person on it. Report pending work through `voss.hud.dirty`. On conflict keep both versions available until the author chooses. Test a failed save followed by switching views.

## Compare peers

When the decision depends on differences, put both values on the same row. Use two labelled `Picker` controls above a single scrolling table. Prefer one shared scroll position to independent panes that drift apart. In narrow widths stack each pair under its attribute. Keep the order and names of both objects visible. For a single pair omit library navigation entirely. Frame both IDs, and verify that swapping them twice restores the comparison.

## Before handoff

Open a direct link with an empty history. Identify the selected object, its parent and the next action without reading explanatory copy. Repeat by keyboard, with a missing target, and on a phone. Compare the geometry before and after a filter returns zero results. Where a user needs to reread, preserve position. Where the object changes, reset to the new target.
