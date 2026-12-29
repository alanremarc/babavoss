[System design](../DESIGN.md)

# Objects and relationships

The HUD has two primary objects. Voss supplies the surrounding browser. A project or personal folder supplies the babas. The domain objects inside a baba retain their own identities and storage.

## Identity and priority

| Object | Identity | Primary information | Secondary information |
| --- | --- | --- | --- |
| Baba | Scope and name in the URL, package in the registry | Mark, name, views | Resource source, installation folder |
| View | Owning baba and framing URL | Title, selection, parent baba | Pin, last visit, observations |

A pin adds a personal name to a view. A visit gives it a timestamp. An observation can give it a reason for attention. These attributes can coexist on the same view.

## Relationships

| From | To a baba | To a view |
| --- | --- | --- |
| Baba | Other babas in its scope | One default, zero or more additional named and personal views |
| View | Exactly one owning baba. | Other views of the same owner |

Home indexes the relationships in both directions. A missing target retains its address. Removing a pin does not delete the resource or its visits.

## Actions and representation

| Object | Primary action | Other actions | Repeated representation |
| --- | --- | --- | --- |
| Baba | Browse views | Open the only view directly | Same mark in the floating HUD, Home results and open stack |
| View | Open | Refine, pin, copy link | Title nested under its baba or beside the parent mark. A filled star identifies the pinned framing. |
| Pinned view | Reopen | Rename, update, refresh when supported, unpin | Same view with its personal title, observed state and available actions |

## Within a baba

| Baba | Containment | Selection and actions |
| --- | --- | --- |
| Baba Voss | Registered projects, personal and project babas → views | Select a project, open a baba or view, or open Settings |
| Deployment | Workflow → run → job → step | The latest matching run follows the workflow. Selecting a run fixes its ID. Jobs reveal their steps. |
| Repository pulse | Repository → issue or commit | State and search narrow the issue list. A selection leads to issue details and its GitHub address. |
| Promptware | Project instructions and skills → references → sections → lines | A skill opens its instructions and reveals its references. Its baba marks open the corresponding views. The reader follows headings and linked files. Source view exposes individual lines. Both representations address the same file and line. |
| Asombro | Private notebook → idea | A title, stage and tags identify an idea inside the unlocked notebook. Only the notebook is addressable outside it. |

The browser handles the relationships between babas and views. Application controls operate on the selected domain object. A URL captures an addressable selection, while the source remains responsible for the contents.

## Selection inside the four babas

Home and babas both support search and selection. A group of related objects narrows a list. A selection in the list opens the object beside it. The list and the detail repeat the same identifying attributes. On narrow screens an inspector places the list above the detail. Promptware opens its navigation in a dialog. Searching, loading and switching objects preserve the positions of the controls.

| Baba | Group and list | Selected object | Related objects and actions |
| --- | --- | --- | --- |
| Promptware | Project instructions and skills by name | Selected document, path and optional numbered source | Section → first line, line → file and section, reference → related file |
| Repository pulse | Issue state → issues, activity → commits | Issue number and title, or commit subject and hash | Label → matching issues, day or author → commits, commit → workflow runs |
| Baba Voss | Project name and baba count | The selected project’s babas, pins and recent views | Open a view or browse the views of a baba |
| Deployment | Workflow → runs | Run number, outcome, revision and subject | Definition → workflow, job → steps, commit → Repository pulse |
| Asombro | Stage and tag → ideas | Title, stage, tags and body | Idea → save or discard, notebook → lock, preview or restore a revision |

The latest run follows its workflow until a selection fixes a run ID. A commit links to runs in the same repository by exact revision. An unavailable target keeps the selected reference visible. A search or filter never silently selects a replacement for an explicitly addressed object.

Asombro keeps its selection, filters, note drafts and the decrypted revision in the unlocked document. Entering a revision preview requires a clean draft. The preview is read-only. Leaving it restores the current notebook. Confirming a restore writes the entire selected revision as a new encrypted revision against the expected current revision. A failed operation retains the local contents.
