# Object-oriented UX with ORCA

Run the four rounds on the actual work. Show the model to the person in the conversation. The interface itself shows only objects.

## 1. Discovery

Start with the person's nouns. Which things can they point to, revisit, change or discuss independently? Record actual instances and compare them. In a delivery monitor, Release is a workflow, #35 is a run, and the build is a job inside that run. Failure is a state. Refresh is an action. A booking that only ties a sponsor to an episode is a relationship: it is a row on both and has no screen of its own. A total, a chart and a dashboard are none of these. They are attributes of an object, or they go.

## 2. Requirements

For each object, record the relationships, calls to action and attributes. Trace the relationship both ways. Include the source of each attribute and what happens if a related object disappears.

| Object | Relationships | Calls to action | Identifying attributes |
| --- | --- | --- | --- |
| Workflow | Many runs | Select, inspect definition | Name, file, latest outcome |
| Run | One workflow, many jobs | Select, pin, open on GitHub | Run ID, number, outcome, commit |
| Job | One run, many steps | Expand, collapse | Name, outcome, duration |

Check what each participant can do. A browser grant can open a view. A private notebook still requires a passphrase. A link to a resource grants no access.

## 3. Prioritization

Choose the primary action and two identifying attributes for each object. Compare the frequent path, a returning visit and an exception. Promote the relationship used most often. For a failed release the path is workflow, run, failing job, failing step. The workflow file can stay one action away.

## 4. Representation

Give each object one screen and order the screens from the collection down to the smallest object. The first screen needs a cut of the collection: the few objects that ask for a decision now, then rows for all of them and for the other collections. A relationship is the way from one screen to the next. Each screen shows its object, the attributes that decide whether to go on, and its related objects as rows. Leave the rest one level down. Write the path as a sentence before drawing it: workflows, one workflow, one run, its failing step.

| Screen | Question it answers | Attributes | Rows |
| --- | --- | --- | --- |
| Deliveries | Which workflow needs me? | None | Failing workflows with the age of the failure, then All workflows |
| Workflow | Since when does it fail? | File, latest outcome | Runs with outcome and time |
| Run | What broke? | Commit, duration | Failing jobs with their first failed step, then the other jobs |

A row that leads back up a relationship is fine: a run can open its commit, and the commit its runs. The address holds the objects on the way, so Back still names the right one.

Use one recognizable representation per object across the list, selected state, detail and related objects. Keep the identity fixed as attributes change. Make the most useful relationships navigable. Place a run's pin action beside the run and its status. Use a short title for an addressable framing in views.json. A view of failures can stay useful when none match.

Verify a fresh visit, a specific deep link, a missing item and a return from a related object. Remove instructional copy and try the path again. The selected object, its parent and its available actions should still be apparent.
