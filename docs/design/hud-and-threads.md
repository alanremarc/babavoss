[System design](../DESIGN.md)

# HUD and threads

The HUD gives a person two scales of control. Inside a baba they can explore and change the work. Across babas they can decide which question deserves attention next. The launcher lists instruments. Bookmarks preserve questions. Threads preserve conversations.

## One concern, several views

An editor keeps three links together under *Atlas education review*.

| Bookmark | What it opens |
| --- | --- |
| Losing readers | The explorer filtered to education articles with declining readership |
| Compare the leads | A comparison of the opening paragraphs of articles 12 and 47 |
| Rewrite the lead | Article 12 in the draft editor |

Each link works independently. The grouping belongs to the person. The same article can appear in another collection for a different reason. Grouping links neither creates a shared work object nor requires the babas to know about one another.

While a view is open, the HUD provides navigation, bookmarking, link sharing and access to related conversations. A baba can contribute a title, an explanation of what is visible and references to relevant resources. **Open with** is available when a target baba understands those references and can express them in its own [framing](framing.md#reframing-across-babas).

## Attention while closed

A saved question can acquire a new answer while its tab is closed. The HUD distinguishes three sources of information.

| Source | What the HUD can know |
| --- | --- |
| Open baba | What the application last described for the displayed framing |
| Optional host observation | What an authorized read found for the bookmarked framing, even with no open document |
| Agent harness | Whether an associated thread is running, waiting or finished |

For example, the explorer observes a bookmarked question after a weekly report arrives. Its answer includes a signal pointing to a narrower comparison.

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

The bookmark keeps its original URL. The signal offers a new one. The key identifies the condition within this bookmark, so a later observation can update or clear it.

An explicit refresh or a known source change can trigger a read-only [host function](resources-and-host.md#optional-host-functions). Voss records the observed framing, result and time. A late answer for a previous bookmark URL cannot replace the current answer. A failed refresh leaves the previous result marked stale. Without a fresh observation the HUD has no evidence that a condition has cleared. A simple page with no observer remains a useful bookmark.

| Indicator | Meaning |
| --- | --- |
| Unseen | The observed content differs from what the person last viewed. A new check with identical results adds no unseen change. |
| Needs attention | The baba reports an outstanding condition. Viewing it leaves it open. A successful observation with an empty attention list clears the reported conditions. |
| Agent active | The harness reports activity in a related thread. An unavailable harness leaves activity unknown. |

## From a view to a conversation

A thread can supply a link directly. The reverse path works even when the person started alone. The person selects two articles and opens **Ask agent** beside the comparison. The HUD captures the URL and the baba's description together. The person can inspect the context, add a question and choose a destination.

| Part of the message | Meaning |
| --- | --- |
| “What changed for these two?” | The person's question |
| Current URL | The exact framing at capture time |
| Optional description | What the baba reported when the question arose |
| Optional resource references and revisions | Evidence the agent can look up with its own access |

The message carries a point-in-time description alongside a potentially live link. Its context excludes the page's private storage and unsaved input unless the person explicitly includes them. Sending a message leaves the view open. Later navigation cannot change the captured question.

An optional T3 Code adapter can start a thread, reply to an existing one and show accessible conversations beside the baba. An association records the framing URL and the harness's environment and thread identifiers. Either side can have several associations. The harness owns delivery, agent execution and conversation history. A link conveys no authority to read a resource or a thread.

A baba can propose a question through `voss.agent`. The HUD owns the send interaction. Loading a URL or changing a filter never starts a thread. Without an adapter, a copied URL still works in a conversation.

## Across devices

A mobile HUD can connect to the same personal Voss instance. Bookmarks, their last observations, seen status and thread associations follow the person. A phone can show the reason for attention, open the relevant framing or send a question. A desktop can later open the same URL against current resources.

Each device has its own open documents, navigation history and unfinished gestures. A disconnected device can display cached observations with their age. Reconnecting refreshes the available evidence. There is no second copy of the work for the HUD to merge.
