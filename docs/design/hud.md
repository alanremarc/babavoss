[Baba Voss](../DESIGN.md) / Browser contract

# Home and the HUD

**Home finds work. The floating HUD switches between open babas.** The active baba occupies the viewport. An open view, a mounted document and a running tool have independent lifetimes.

## Home

Home is the built-in baba with identity `voss/home`. It works with an empty registry. Its own framing selects the directory shown in the content pane. A project selection has no effect on a different tab or on the host's working directory.

| Address | Selection |
| --- | --- |
| `/` | All babas |
| `/personal` | Personal babas |
| `/atlas` | Registered project |
| `/atlas@rough-cut` | Linked worktree and project-wide babas |
| `/settings?project=atlas` | Settings with a return path to Atlas |
| `/atlas/editor?clip=42` | The editor itself |

The sidebar holds global search, personal and project locations, linked worktrees and Settings. Width and collapse state are preferences. A compact chooser replaces the sidebar on narrow screens. The selected project's path appears in the footer. The host resolves the path separately from public addresses.

The content pane starts with open work and ends with what is installed.

| Group | Contents |
| --- | --- |
| Needs attention | Pins whose condition still holds, with the reason |
| Pinned | The remaining pins |
| Recent | The latest six visits outside the pins, with their time |
| Babas | Each available baba once |

Selecting a baba opens it. A separate control on its row leads to its pinned, named and recent views. An empty group is absent.

Search spans locations, including other worktrees. The group holding the closest match comes first, and the best match leads each group. The selected project wins between equal names. A named or recent view matches on its own title. Clearing the query restores the selection. Search text stays local.

A project registration starts with a native directory choice. The host returns a preview and a temporary selection ID. Confirmation registers that directory under a unique name. Cancellation leaves the registry unchanged. Selecting an existing registration or known worktree reuses its address.

## Open stack

| Event | Result |
| --- | --- |
| Open a baba | Its avatar becomes the floating control. The tab remembers the URL. |
| Drag the avatar at once | It follows the pointer and stays where it is released. Escape puts it back. |
| Hold the avatar | After 80 ms it expands into the stack. Dragging highlights the entry under the pointer and releasing opens it. Releasing outside the stack or back on the active entry changes nothing. |
| Click or tap the avatar, or press Ctrl+K or ⌘K | It expands and stays until an entry is chosen, focus leaves or Escape is pressed. |
| Move inside a baba | Its entry follows the URL and keeps its place. |
| Open another view of an open baba | Add an entry. Both views share one document. |
| Open the plain address of an open baba | Take over the entry used last. |
| Select an entry | Open its last URL in the document that is already there. |
| Close an entry | Release its document with the last view that uses it, after a confirmation if it reports unsaved edits. Closing the active entry returns to the previous view or Home. Home remains open. |
| Reload | Restore tab-local addresses and load the active document. The other open documents load once it is on screen. |
| Lock | Revoke browser access and clear the open stack. |

The avatar and the active entry are one object. The stack opens around the avatar, with the active entry in its place under the pointer. Home comes first and the other entries keep the order in which they were opened. Where an edge of the window leaves no room for that order, the active entry moves along it to the avatar and the rest keep theirs. The stack opens to the right. Where only the left has room, it opens there and the marks move to the end of their rows, so they stay in the avatar’s column. Titles always start at the left. Each entry shows its baba’s avatar and its title, plus its project or worktree when that differs from the current one. The avatar starts in the lower left corner. Dragging it, or the arrow keys while it has focus, changes its position, which Voss remembers. **Reset position** in its menu returns it to that corner. Secondary click or Shift+F10 exposes actions for the targeted view. Copy link copies the framing URL. Closing a view leaves pins, saved work and independently running operations intact.

## Switching

Home and every open baba keep their documents, along with scroll positions, drafts and unsaved edits. A switch changes the address and the avatar at once, then the screen.

| Moment | On screen |
| --- | --- |
| The next view is getting ready | The previous baba, without accepting input |
| Still not ready after 400 ms | The mark of the next baba on the plain background |
| Ready | The next baba |

A view is ready when its first reads have answered and the result is drawn. A document that was on screen before is shown after 150 ms at the latest, and a new one 600 ms after it has loaded. From then on the baba shows its own progress. A page without the SDK is ready once it has loaded. An open document that is not active receives no frame and starts no operation.

## A baba as the page

`/~` before the address of a baba opens it as the page itself, without the frame of the HUD around it. Both forms stand side by side while they are compared. Home exists only in the framed form.

| | In a frame | As the page |
| --- | --- | --- |
| Address | `/asombro/dimas` | `/~/asombro/dimas` |
| Document | Without an origin of its own | With the origin of Voss |
| Switcher | Around the frame | In a shadow root of the page, with styles, keys and focus of its own |
| Operations | Everything the HUD may ask for | Tools, storage and watching of the baba, visits, pins and the library, at `/_/page/run` |
| Network | None | Voss alone, at `/_/page/run` and `/_/logout` |
| A switch | Shows a document that stayed loaded | Loads the next page. Scroll positions, playback and embedded pages start over. |

A tool that inspects a page sees the elements of a baba only in the second form. The origin lets the baba act as Voss through another window, so this form separates mistakes and not hostile code.

The browser keeps the page before on screen until the next one is drawn, for at most about half a second. Drafts and the last answers of the reads wait in the tab. The next opening draws them at once and reads again behind them, and a switch does not ask about drafts. Closing the tab still does. Locking forgets both.

The position of the avatar is kept by Voss for all tabs and browsers, and arrives with the document in either form.

## Pins and attention

A named view comes from an application. A visit records a personal encounter. A pin saves a URL under a personal name. These can refer to the same address. A pin survives closing the tab and keeps its address even if the target becomes unavailable.

Reframing leaves the starting pin intact. The browser history entry remembers that pin so an adjusted framing can replace it or become a second pin. Moving a pin to an occupied address fails without changing either. An observation remains associated with the URL that produced it. Unpinning removes the pin and its observations.

An active baba can describe an outstanding condition with a stable key, reason and destination URL. An optional read-only observer can refresh a pinned view while its document is closed. A failed refresh marks the previous observation stale. A cancelled refresh leaves it as it was. A late result for a superseded address cannot replace a newer answer.

**Unseen** means the observation differs from the last one seen. **Needs attention** means a condition still holds. Reading a signal can clear unseen status while the underlying problem persists. An [audit record](diagnostics.md) describes a past event. An attention signal describes a condition supported by the latest available evidence.
