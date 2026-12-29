[System design](../DESIGN.md)

# HUD

The active baba occupies the viewport. The HUD floats above it, initially at the bottom center. Its avatar matches the current view in the picker. Views of the same baba share an avatar. The built-in Baba Voss views use the two-eye mark. Hover or keyboard focus reveals the current baba and view. A dot indicates attention reported by the active baba. Dragging or pressing arrow keys with the mark focused moves it within the visible area. The browser remembers its relative position locally. Reset position restores the default.

The picker footer identifies the current view and provides pin, attention, copy and lock actions. The star reflects whether the displayed framing is pinned. Copy link puts only the current URL on the clipboard. The baba owns the controls that adjust the framing.

## Home

After authentication the root serves the bundled Baba Voss application. The selected Home path supplies its SDK framing. Home and Settings are named views of this baba. They use the same two-eye mark, SDK, isolated document, browser history and pin actions as other views.

| Framing | Contents |
| --- | --- |
| `/` | All personal and project babas, pins and recent views |
| `/babavoss` | One registered project, identified by its registration name or the checkout directory name |
| `/personal` | Personal babas and their views |
| `/settings` | The current host, running version and [release check](installation.md#release-status) |

Home shows a project list beside the views and babas. Each registered project has a link and a count of its babas. All babas and Personal are separate choices. Long lists support project search. On narrow screens the selected project opens the same list. All babas shows the source of each baba. A project with no babas remains selectable and has an empty list.

The Projects heading includes Add project even when the list is empty. The host desktop supplies the folder. Home shows the folder, discovered baba count and editable registration name. Confirmation adds the project and selects its URL. Cancellation leaves the registry unchanged. A folder already registered opens under its existing name.

Settings preserves an optional project or personal selection in its query for the return to Home. An unknown project or invalid combination has an explicit recovery action. Search text stays local. Each tab has its own framing. Selecting a project changes the list inside Home. The HUD picker remains global.

## Picker

The mark, Ctrl+K or ⌘K opens the picker over the active baba. Dismissing it preserves unfinished input. The [object map](objects.md) describes the two kinds of result.

| Group | Contents |
| --- | --- |
| Open | Other babas still open in this tab, most recently active first, each at its last framing |
| Pinned | Personal views, with any observed changes or attention on their rows |
| Recent | The latest unpinned views outside the built-in baba, with older visits available through search |
| Babas | Installed applications. A baba with multiple views opens its list. A single view opens directly. |
| Baba Voss | The built-in baba’s named views. Home omits this group from its own unfiltered results. |

Open is specific to the floating HUD. It excludes the current baba, whose view is in the footer. A URL listed in Open is omitted from subsequent groups of views. Closing or reloading the tab clears Open. Search includes named views without a prior visit. Within a baba the picker lists pins and its predefined views. Arrow keys move the selection and Enter opens it. Escape clears a query, returns from a baba or dismisses the picker, in that order. A missing baba leaves its pins removable.

Hovering or focusing an icon reveals its action. The floating mark and picker results expose a context menu through secondary click or Shift+F10. View actions use the selected URL even when another view is open. The browser handles modified link clicks and text editing menus.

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
