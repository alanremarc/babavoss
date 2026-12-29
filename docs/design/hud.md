[System design](../DESIGN.md)

# HUD

The active baba occupies the viewport. The HUD floats above it, initially at the bottom center. The collapsed avatar identifies the active baba. A dot indicates attention. Dragging or pressing arrow keys with the avatar focused moves it within the visible area. The browser remembers its relative position locally. Reset position restores the default.

Clicking the avatar switches between Home and the most recently active baba. Hover, touch or Ctrl+K (⌘K on Mac) expands the open stack. Home stays first and cannot close. Selecting an entry returns to its last URL. Closing the active baba returns to the previous open baba or Home. Escape dismisses the stack without changing the view. Secondary click or Shift+F10 exposes view actions, including pin and copy. Copy link puts only the framing URL on the clipboard.

Each tab remembers one open URL per baba and checkout in session storage. Reload restores links. Only the active document loads initially. Eligible readers can remain mounted while inactive, with their SDK access suspended. Closing an entry releases its reader. Pins, history and resources survive closing. Lock clears the open stack.

## Home

After authentication the root serves the bundled Baba Voss application. The selected Home path supplies its SDK framing. Home and Settings are named views of this baba. They use the same two-eye mark, SDK, isolated document, browser history and pin actions as other views.

| Framing | Contents |
| --- | --- |
| `/` | All personal and project babas, pins and recent views |
| `/babavoss` | One registered project, identified by its registration name or the checkout directory name |
| `/babavoss@picker` | A linked worktree, its local views and the babas shared across the project |
| `/personal` | Personal babas and their views |
| `/settings` | The current host, running version and [release check](installation.md#release-status) |

Home has a resizable, collapsible sidebar with global search, project navigation and Settings. The adjacent pane displays the selection or search results. The sidebar width and collapsed state are personal display preferences. Each project row shows the checked-out branch or revision when available and otherwise the number of babas. Linked worktrees appear below the project with a folder and branch icon. Home shows the selected directory’s local path in the footer. Long paths retain the final directory names. All babas and Personal are separate choices. On narrow screens the selected project opens the same list. All babas shows the source of each baba. A project with no babas remains selectable and has an empty list.

The Projects heading includes Add project even when the list is empty. The host desktop supplies the folder. Home shows the folder, discovered baba count and editable registration name. Confirmation adds the project and selects its URL. Cancellation leaves the registry unchanged. A folder already registered opens under its existing name. Selecting one of its linked worktrees opens that location without creating a second project.

Settings preserves an optional project or personal selection in its query for the return to Home. An unknown project or invalid combination has an explicit recovery action. Search text stays local. Each tab has its own framing. Selecting a project changes the list inside Home. Search spans projects, worktrees, babas and views from every location. Clearing it restores the selection. On small screens the directory opens from the selected location.

## Finding views in Home

The right pane lists the babas available at the selected location. Home, Personal and Settings are outside that list. A worktree separates checkout-specific babas from those shared across the project. Scrollable lists fade only at edges with more content.

A baba with a single unpinned view opens directly. Otherwise its row leads to its pinned, named and recent views. A star marks babas with pins. Search also reaches these views directly. Explicitly pinned Home views and pins whose baba is unavailable remain searchable from All babas. Arrow keys move the selection and Enter opens it. Escape clears a query or returns to the baba list.

Hovering or focusing an icon reveals its action. The floating mark, stack and Home results expose a context menu through secondary click or Shift+F10. View actions use the selected URL even when another view is open. The browser handles modified link clicks and text editing menus.

## Pins

A pin names one URL. Opening a pinned URL and changing the framing keeps the original pin. The browser history entry remembers the starting pin within that baba. This information stays out of the URL. A different pinned framing becomes its own starting point.

| Action | Result |
| --- | --- |
| Pin view | Give the current framing a personal name |
| Pin as new | Keep the starting pin and name a second framing |
| Update pin | Move the starting pin to the adjusted framing, retaining its name |
| Rename | Change the personal name without altering the URL |
| Unpin | Remove the pin and its observations. Visits and source data remain. |

Moving a pin is atomic. An absent source or an occupied destination leaves both addresses unchanged. Observations belong to the URL where they were made. A new framing starts without the old observation.

## Attention while closed

A saved question can acquire a new answer while its tab is closed. The HUD distinguishes two sources of information.

| Source | What the HUD can know |
| --- | --- |
| Open baba | What the application last described for the displayed framing |
| Optional host observation | What an authorized read found for the pinned framing, even with no open document |

For example, the explorer observes a pinned question after a weekly report arrives. Its answer includes a signal pointing to a narrower comparison.

```json
{
  "title": "Atlas education review",
  "attention": [
    {
      "key": "education-decline",
      "reason": "Two education articles lost readers for a third week.",
      "url": "/personal/explorer?library=atlas&trend=falling&topic=education&selected=12&selected=47"
    }
  ]
}
```

The pin keeps its original URL. The signal offers a new one. The key identifies the condition within this pin, so a later observation can update or clear it.

An explicit refresh or a known source change can trigger a read-only [host function](resources-and-host.md#optional-host-functions). Voss records the observed framing, result and time. A late answer for a previous pin URL cannot replace the current answer. A failed refresh leaves the previous result marked stale. Without a fresh observation the HUD has no evidence that a condition has cleared. A simple page with no observer remains a useful pin.

| Indicator | Meaning |
| --- | --- |
| Unseen | The observed content differs from what the person last viewed. A new check with identical results adds no unseen change. |
| Needs attention | The baba reports an outstanding condition. Viewing it leaves it open. A successful observation with an empty attention list clears the reported conditions. |

## Across devices

A mobile HUD can connect to the same personal Voss instance. Pins, their last observations and seen status follow the person. A phone can show the reason for attention and open the relevant framing. A desktop can later open the same URL against current resources.

Each device has its own open documents, navigation history and unfinished gestures. A disconnected device can display cached observations with their age. Reconnecting refreshes the available evidence. There is no second copy of the work for the HUD to merge.
