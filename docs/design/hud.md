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

Home is a [`Split`](babas-and-sdk.md#layouts). Its side holds global search, personal and project locations, Settings and linked worktrees. On narrow screens a chooser beside the search replaces the side. The bar over the content names the selected place, its branch and its path. The host resolves the path separately from public addresses.

The chooser opens with a field over the same rows as the side, at the selected place. Its button stays marked while it is open. With a fine pointer the field has the focus, on touch it waits for a tap.

| In the chooser | Result |
| --- | --- |
| Arrow keys in the empty field | The focus goes to the selected place, then from row to row. Typing leads back to the field. |
| Type | The closest matches by name, project and branch replace the rows, Settings among them. A worktree shows its project. The first match is marked and the focus stays in the field. |
| Arrow keys while matches are shown | Mark another match, from the last on to the first. |
| Enter | Open the marked match like a click on its link, with Ctrl, ⌘ or Shift too. Without a match nothing happens. |
| No match | **Add project** starts the registration, without the typed text. |
| Escape | Close and forget the typed text. The button gets the focus. Keys that compose a character belong to the input method. |

The content pane starts with open work and ends with what is installed.

| Group | Contents |
| --- | --- |
| Needs attention | Pins whose condition still holds, with the reason |
| Pinned | The remaining pins |
| Recent | The latest six visits outside the pins, with their time |
| Babas | Each available baba once. Dynamic babas carry the label Dynamic. Search matches the words static and dynamic as well as names. |

Home includes the project’s local babas on its next read. An open document keeps its contents when its source folder disappears. Selecting a baba opens it. A separate control on its row leads to its pinned, named and recent views. An empty group is absent.

Search spans locations, including other worktrees. The group holding the closest match comes first, and the best match leads each group. The selected project wins between equal names. A named or recent view matches on its own title. Clearing the query restores the selection. Search text stays local.

The field of this search is a combobox over the groups in the content pane, and nothing opens over them. Each group is a region with a grid, and each row of it holds the link and the button beside it. The focus stays in the field while the arrows mark a row, and Enter opens the marked one. A query marks its best match, and the field and the marked row then get an outline. While the pane holds something else, such as Settings, or nothing matches, the field is collapsed and refers to nothing.

A project registration starts with a choice among the folders of the machine, which Home lists in the page. The host returns a preview and a temporary selection ID. Confirmation registers that directory under a unique name. Cancellation leaves the registry unchanged. Selecting an existing registration or known worktree reuses its address.

## Open stack

| Event | Result |
| --- | --- |
| Open a baba | Its avatar becomes the floating control. The tab remembers the URL. |
| Drag the avatar at once | It follows the pointer and stays where it is released. Escape puts it back. |
| Hold the avatar | After 400 ms it expands into the stack. Dragging highlights the entry under the pointer and releasing opens it. Releasing outside the stack or back on the active entry changes nothing. |
| Click or tap the avatar, or press Ctrl+K or ⌘K | It expands and stays until an entry is chosen, focus leaves or Escape is pressed. |
| Move inside a baba | Its entry follows the URL and keeps its place. |
| Open another view of an open baba | Add an entry. Moving between the two keeps the page. |
| Open the plain address of an open baba | Take over the entry used last. |
| Select an entry | Open its last URL. |
| Close an entry | Forget its drafts with the last view of that baba, after a confirmation if there are any. Closing the active entry returns to the previous view or Home. Home remains open. |
| Reload | Keep the open stack and load the current page again. |
| Lock | Revoke browser access and clear the open stack, drafts and kept answers in every tab. |

The avatar and the active entry are one object. The stack opens around the avatar, with the active entry in its place under the pointer. Home comes first and the other entries keep the order in which they were opened. Where an edge of the window leaves no room for that order, the active entry moves along it to the avatar and the rest keep theirs. The stack opens to the right. Where only the left has room, it opens there and the marks move to the end of their rows, so they stay in the avatar’s column. Titles always start at the left. The HUD alone shows the avatar of the open baba, its page has none. Each entry shows its baba’s avatar and its title, plus its project or worktree when that differs from the current one. The avatar starts in the lower left corner. Dragging it, or the arrow keys while it has focus, changes its position, which Voss remembers. **Reset position** in its menu returns it to that corner. Secondary click or Shift+F10 exposes actions for the targeted view. Copy link copies the framing URL. Closing a view leaves pins, saved work and independently running operations intact.

## Switching

Every address is a page of its own: the document of the baba, with the HUD in a shadow root inside it. A tool that inspects the page sees the elements of the baba. The HUD keeps its styles, keys and focus to itself. A switch leaves one page for the next.

| Moment | On screen |
| --- | --- |
| The next page is getting ready | The page before. The browser holds it. A new tab has none and takes the background of the palette at once. |
| Its first reads have answered and the result is drawn | The next baba |
| Still not ready after about half a second | The next baba with its own progress |

Scroll positions, playback and pages embedded in a baba start over. What a switch would lose otherwise is kept elsewhere:

| What | Where | Until |
| --- | --- | --- |
| Drafts of the framework’s forms and editors | The tab | They are saved or discarded, the entry is closed, or Voss is locked |
| The last answers of the reads | The tab | The next answer, a save, or Voss is locked. The next opening draws them at once and reads again behind them. |
| The position of the avatar | Voss, for all tabs and browsers | It is moved. It arrives with the page. |

A baba that keeps its unsaved edits only in the document reports them, and the browser asks before the page goes.

## What a page may do

| | Home | Another baba |
| --- | --- | --- |
| Operations | All of the HUD, at `/_/api/run` | Its tools, its storage and what it watches, along with visits, pins and the library, at `/_/page/run` |
| Network | Voss alone | Voss alone |

All pages have the origin of Voss. The limits separate mistakes, not hostile code: a baba could open Home in another window and act there as the person. The code of an installed baba is trusted like any program of its project.

A dynamic baba can frame a static baba or a window through `/_/embed/<scope>/<baba>` with the target's query. This route requires browser access and allows only same-origin ancestors. Home, other dynamic babas and ordinary top-level URLs stay outside frames. The embedded document has its own address, SDK, grants and file watches. The containing page alone owns the HUD, visit and open stack.

On navigation the embedded player posts `{type: "voss:frame", url}` to its same-origin parent. The URL is the scoped path and current query. Face keeps that framing in the tab by thread, widget and starting URL, together with the selected item of each deck. A changed starting URL opens the new view.

## Pins and attention

A named view comes from an application. A visit records a personal encounter. A pin saves a URL under a personal name. These can refer to the same address. A pin survives closing the tab and keeps its address even if the target becomes unavailable.

Reframing leaves the starting pin intact. The browser history entry remembers that pin so an adjusted framing can replace it or become a second pin. Moving a pin to an occupied address fails without changing either. An observation remains associated with the URL that produced it. Unpinning removes the pin and its observations.

An active baba can describe an outstanding condition with a stable key, reason and destination URL. An optional read-only observer can refresh a pinned view while its document is closed. A failed refresh marks the previous observation stale. A cancelled refresh leaves it as it was. A late result for a superseded address cannot replace a newer answer.

**Unseen** means the observation differs from the last one seen. **Needs attention** means a condition still holds. Reading a signal can clear unseen status while the underlying problem persists. An [audit record](diagnostics.md) describes a past event. An attention signal describes a condition supported by the latest available evidence.
