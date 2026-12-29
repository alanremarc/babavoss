[System design](../DESIGN.md)

# Framing and URLs

A baba defines a language of possible perspectives. The person speaks it through direct manipulation. An agent can compose or read the same language as a URL, using the vocabulary described in a skill.

## Address

```text
https://voss.example/personal/explorer?library=atlas&trend=falling
└──── instance ────┘ └─scope┘ └─baba─┘ └──────── framing ───────┘
```

The root `/` shows Home. A single segment such as `/atlas` or `/personal` selects a project or personal babas. `/settings` opens Settings. A second segment identifies the baba, as in `/atlas/explorer`. The package remains part of its internal identity. Two babas in one scope cannot claim the same name. The host uses `/_/` for its SDK, assets and services.

A project scope can include a worktree key after `@`. For example, `/babavoss@picker` opens Home in that worktree and `/babavoss@picker/promptware?file=AGENTS.md` opens its instructions. Omitting the key selects the registered checkout. The key comes from Git’s worktree identity, independent of the branch. Removed worktrees leave unresolved links. Project-wide babas keep their project address.

Voss resolves the path through the [registry](babas-and-sdk.md#discovery). The query belongs to the baba. An address names the intended instance, application and perspective. Access to each referenced resource is checked independently.

The SDK decodes a single occurrence of a query key as a string and repeated occurrences as an ordered list of strings. The baba interprets cardinality, units, defaults and valid combinations. Query keys use ordinary URL encoding. A missing key and an empty value are distinct.

The editorial explorer illustrates one such vocabulary. Its skill and its browser controls use the same meanings.

| Parameter | Meaning in this baba |
| --- | --- |
| `library=atlas` | Read the Atlas catalogue |
| `trend=falling` | Compare the last two complete weeks and show articles whose readership fell |
| `topic=education` | Restrict the result to one topic |
| `selected=12&selected=47` | Compare those articles in that order |
| `report=week-38-r2` | Evaluate against a specific immutable report held by the library |

An updated baba can still interpret an older vocabulary or report that the framing is unsupported. Changing a default that affects the meaning of a saved question requires a way to distinguish the two interpretations.

Stable resource identifiers survive reordering. If article 12 leaves the result, the view identifies the missing selection. It never silently substitutes the twelfth row. An invalid scope, unsupported filter or unavailable report produces an explanation and a route to revise the framing. In particular, a failed filter cannot silently widen the target of an edit.

## The round trip

| Event | Result |
| --- | --- |
| Open a link | Voss resolves the baba and supplies the frame. The baba reads the indicated resources and renders the view. |
| Select two articles | The baba updates the frame. Voss updates the visible URL. The new link carries the selection. |
| Change a filter repeatedly while typing | The baba can replace the current history entry until the next distinct navigation. |
| Use Back or Forward | Voss restores the addressed framing. The baba renders it against available observations. |
| Save an article | The library records a change. The same URL can now yield a different view. |
| Copy the link | The link retains the framing at the moment of copying. Later navigation leaves the copied URL unchanged. |

Navigation alone performs no domain write and grants no capability. Back can restore a comparison. Undoing an edit belongs to the source that accepted it.

## What survives a link

A fresh opening preserves the meaning of the framing without a previous tab, private preference or conversation. Column width, a hover and unfinished typing may stay local. A selection that gives meaning to *these two articles* travels in the URL. A durable note about them lives in a resource.

A live link evaluates relative terms such as *last week* when opened. A link to a report pins only the evidence covered by that report. A pinned readership comparison can sit beside a current article draft. The view identifies which material is historical. Exact reproduction depends on the source retaining the relevant revisions.

Large selections and complex queries can have their own address in the source system. For example, `collection=autumn-review` can replace thousands of article IDs. The collection has its own access rules and may itself change. A fixed collection requires a retained revision.

Links can appear in history, logs and conversations. The framing contains shareable references. Credentials stay with the host or source. Sensitive details can remain behind an access-controlled reference.

## Reframing across babas

The explorer and the editor have different vocabularies. Both understand an Atlas article reference. Opening the selected article in the editor can produce this address.

```text
https://voss.example/personal/editor?library=atlas&article=12
```

The translation preserves the article identity. The explorer's trend filter has no meaning in the editor. Back returns to the comparison. Voss can carry a URL between babas without knowing what an article is.
