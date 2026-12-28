[System design](../DESIGN.md)

# HUD

The current view is the navigation control. Its mark, baba and title open the picker. The star reflects whether the displayed framing is pinned. Copy link puts only the current URL on the clipboard. The baba owns the controls that adjust the framing.

## Picker

The root URL opens the picker. Ctrl+K or ⌘K and the current view open the same picker over the running document. Dismissing it preserves unfinished input. The [object map](objects.md) describes the two kinds of result.

| Group | Contents |
| --- | --- |
| Pinned | Personal views, with any observed changes or attention on their rows |
| Recent | The latest unpinned views, with older visits available through search |
| Babas | Installed applications. A baba with multiple views opens its list. A single view opens directly. |

Search includes named views without a prior visit. Within a baba the picker lists pins and its predefined views. Arrow keys move the selection and Enter opens it. Escape clears a query, returns from a baba or dismisses the picker, in that order. A missing baba leaves its pins removable.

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
      "url": "/b/personal/editorial/explorer?library=atlas&trend=falling&topic=education&selected=12&selected=47"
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
