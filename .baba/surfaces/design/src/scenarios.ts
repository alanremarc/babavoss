// The scenarios, one table: each a script of steps played on the demo project, in order. A step is one move by one party:
// starting the root, the agent reading, calling, finishing (`done`), resuming (`resume`), checking/undoing history,
// waiting, or running a program with `baba`; the person acting on the page (optionally reclaiming control with `take`);
// the build moving by itself; the demo's code changing under the root; the root going to sleep. Nothing told is written here.
// The demo's tabs open in the order the script opens them: tasks is /tabs/1 wherever it is opened first.

export type Step =
  /** Starts the demo runtime (`baba start`) and opens `/` as the agent's first read. */
  | { kind: "start" }
  /** The person sends a message in chat (no hook runs; recorded as context for the scenario). */
  | { kind: "say"; text: string }
  /** The agent reads a path with the word (`baba PATH`). */
  | { kind: "read"; path: string }
  /** The agent calls a handle with the word (`baba PATH HANDLE ...`). */
  | { kind: "call"; path: string; handle: string; args?: Record<string, string> }
  /** The agent runs a floor/history verb (`baba [PATH] done|resume|past|undo|redo|reset`). */
  | { kind: "verb"; verb: "done" | "resume" | "past" | "undo" | "redo" | "reset"; path?: string }
  /** The agent starts `wait SECONDS` with the word; its answer comes at the next `waited`. */
  | { kind: "wait"; seconds: number }
  /** The wait ends: its answer. */
  | { kind: "waited" }
  /** The person calls a handle on the page; `take` sends TAKE_HEADER to reclaim an agent-owned tab atomically. */
  | { kind: "act"; path: string; handle: string; args?: Record<string, string | number>; take?: true }
  /** The build moves by itself: a status line, `running`, `passed` or `failed: why`. */
  | { kind: "build"; line: string }
  /** The root goes to sleep, as the agent's `sleep` puts it; the next command wakes it. */
  | { kind: "sleep" }
  /** The person's page goes where the agent last pointed them (`show`). */
  | { kind: "go" }
  /** The person makes several calls on the page in a row, as by clicking down a list. */
  | { kind: "acts"; what: string; calls: { path: string; handle: string; args?: Record<string, string | number> }[] }
  /** The agent runs one program with the word's `-e`. */
  | { kind: "program"; what: string; code: string }
  /** The demo's code changes on disk: each edit replaces text in a file of a surface, which must be there. */
  | { kind: "code"; what: string; surface: string; file: string; edits: [string, string][] }
  /** The root is seen to have loaded the code changed last, waited on as its surfaces' descriptions at / show it, bounded. */
  | { kind: "reloaded" }
  /** Time passes with no call, as while the agent thinks: seconds on the demo's clock, which pass at once. */
  | { kind: "pause"; seconds: number }

/** A step as a script has it: `timing` says why what it was told may vary with timing, and so is recorded, not settled. */
export type Scripted = Step & { timing?: string }
/** `group`: the canonical moments, or a kind of noise. */
export type Scenario = { name: string; group: "canonical" | "noise"; title: string; about: string; steps: Scripted[] }
export const GROUPS: Record<Scenario["group"], string> = { canonical: "Canonical", noise: "Noise" }

const opened = (...surfaces: string[]): Scripted[] => surfaces.map((surface) => ({ kind: "call", path: "/", handle: "open", args: { surface } }))

/** A program that adds each title as a task at a tab, printing each call's outcome. */
const adding = (tab: string, titles: string[]) => `for (const title of ${JSON.stringify(titles)}) console.log((await root.call(${JSON.stringify(tab)}, "add", { title })).outcome)`

const RELEASE = [
  "Freeze the branch",
  "Write the notes",
  "Bump the version",
  "Update the changelog",
  "Run the full specs",
  "Check the docs build",
  "Tag the release",
  "Publish the package",
  "Announce it",
  "Close the milestone",
  "Open the next one",
  "Thank the contributors",
]
const FORTY = Array.from({ length: 40 }, (_, i) => `${["Port", "Check", "Write", "Review", "Fix"][i % 5]} part ${i + 1} of the release`)

export const SCENARIOS: Scenario[] = [
  {
    name: "start",
    group: "canonical",
    title: "A session starts",
    about: "A fresh session on the demo project, no tab open, no hooks: the agent reads / directly via the CLI.",
    steps: [{ kind: "start" }, { kind: "say", text: "Let's plan the release." }],
  },
  {
    name: "work",
    group: "canonical",
    title: "The agent works a surface",
    about: "The agent opens tasks, reads it, adds two (lazily taking ownership with a 1-line steering footer), marks one done, and releases with `done`.",
    steps: [
      { kind: "start" },
      { kind: "say", text: "Track the release as tasks." },
      ...opened("tasks"),
      { kind: "read", path: "/tabs/1" },
      { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Write the notes" } },
      { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Tag the release" } },
      { kind: "read", path: "/tabs/1/tasks/1" },
      { kind: "call", path: "/tabs/1/tasks/1", handle: "done" },
      { kind: "verb", verb: "done", path: "/tabs/1" },
    ],
  },
  {
    name: "beside",
    group: "canonical",
    title: "Pull-based diffs after the person acts",
    about: "After the agent releases tasks with `done`, the person adds a task and the build changes: the agent pulls the net diff on its next read.",
    steps: [
      { kind: "start" },
      { kind: "say", text: "Add a task for the changelog and keep an eye on the build." },
      ...opened("tasks", "build"),
      { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Write the changelog" } },
      { kind: "verb", verb: "done", path: "/tabs/1" },
      { kind: "act", path: "/tabs/1", handle: "add", args: { title: "Bump the version" } },
      { kind: "build", line: "running" },
      { kind: "build", line: "failed: 2 specs fail" },
      { kind: "read", path: "/" },
      { kind: "act", path: "/tabs/1/tasks/2", handle: "done", args: { n: 2 } },
      { kind: "build", line: "running" },
      { kind: "build", line: "passed" },
      { kind: "say", text: "Where are we?" },
      { kind: "read", path: "/tabs/1" },
    ],
  },
  {
    name: "reclaim",
    group: "canonical",
    title: "Single-owner floor control and reclaim",
    about: "The agent holds tasks; the person takes control to edit; the agent's next read and write are refused until it explicitly runs `resume`.",
    steps: [
      { kind: "start" },
      ...opened("tasks"),
      { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Draft the release notes" } },
      { kind: "act", path: "/tabs/1", handle: "add", args: { title: "Person edit blocked" } },
      { kind: "act", path: "/tabs/1", handle: "add", args: { title: "Person takes control" }, take: true },
      { kind: "read", path: "/tabs/1" },
      { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Blocked write" } },
      { kind: "say", text: "Okay, go ahead." },
      { kind: "verb", verb: "resume", path: "/tabs/1" },
      { kind: "read", path: "/tabs/1" },
    ],
  },
  {
    name: "decision",
    group: "canonical",
    title: "The person's decision",
    about: "The agent marks a task done and releases; approves the first on the person's word; the person approves the second on the page, and the agent pulls the diff.",
    steps: [
      { kind: "start" },
      { kind: "say", text: "Write the notes and the changelog, and have me check each." },
      ...opened("tasks"),
      { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Write the notes" } },
      { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Write the changelog" } },
      { kind: "call", path: "/tabs/1/tasks/1", handle: "done" },
      { kind: "verb", verb: "done", path: "/tabs/1" },
      { kind: "say", text: "The notes are good: approve them." },
      { kind: "call", path: "/tabs/1/tasks/1", handle: "approve" },
      { kind: "call", path: "/tabs/1/tasks/2", handle: "done" },
      { kind: "verb", verb: "done", path: "/tabs/1" },
      { kind: "act", path: "/tabs/1/tasks/2", handle: "approve", args: { n: 2 } },
      { kind: "say", text: "Anything left?" },
      { kind: "read", path: "/tabs/1" },
    ],
  },
  {
    name: "break",
    group: "canonical",
    title: "A break and turn history",
    about: "Work, sleep overnight, wake on read, and inspect turn-level versions with `past`.",
    steps: [
      { kind: "start" },
      { kind: "say", text: "Track the release as tasks." },
      ...opened("tasks", "build"),
      { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Write the notes" } },
      { kind: "verb", verb: "done", path: "/tabs/1" },
      { kind: "act", path: "/tabs/1", handle: "add", args: { title: "Tag the release" } },
      { kind: "build", line: "running" },
      { kind: "read", path: "/activity" },
      { kind: "act", path: "/tabs/1/tasks/1", handle: "done", args: { n: 1 } },
      { kind: "build", line: "passed" },
      { kind: "sleep" },
      { kind: "say", text: "Where were we?" },
      { kind: "read", path: "/" },
      { kind: "verb", verb: "past", path: "/tabs/1" },
      { kind: "read", path: "/activity" },
    ],
  },
  ...NOISE(),
]

/** The noise scenarios: each checks that unrelated activity stays quiet and compact. */
function NOISE(): Scenario[] {
  return [
    {
      name: "housekeeping",
      group: "noise",
      title: "The person changes settings",
      about: "While the agent works, it points the person to a task with `show`, and the person changes a setting: housekeeping stays out of the agent's way.",
      steps: [
        { kind: "start" },
        { kind: "say", text: "Add the release tasks and watch the build." },
        ...opened("tasks", "build"),
        { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Write the notes" } },
        { kind: "verb", verb: "done", path: "/tabs/1" },
        { kind: "build", line: "running" },
        { kind: "build", line: "failed: 1 spec fails" },
        { kind: "call", path: "/", handle: "show", args: { at: "/tabs/1/tasks/1" } },
        { kind: "go" },
        { kind: "act", path: "/", handle: "open", args: { surface: "settings" } },
        { kind: "act", path: "/tabs/3/appearance", handle: "theme", args: { mode: "both", theme: "claude" } },
        { kind: "say", text: "Go on." },
        { kind: "read", path: "/tabs/1/tasks/1" },
        { kind: "sleep" },
        { kind: "say", text: "Back. Where were we?" },
        { kind: "read", path: "/tabs/1" },
      ],
    },
    {
      name: "explained",
      group: "noise",
      title: "One event, one net diff",
      about: "Twelve tasks; the person approves one on the page. Reading the tab pulls a concise net diff.",
      steps: [
        { kind: "start" },
        { kind: "say", text: "Plan the release as tasks; I'll approve them as they are done." },
        ...opened("tasks"),
        { kind: "program", what: "add the twelve release tasks", code: adding("/tabs/1", RELEASE) },
        { kind: "call", path: "/tabs/1/tasks/3", handle: "done" },
        { kind: "verb", verb: "done", path: "/tabs/1" },
        { kind: "act", path: "/tabs/1/tasks/3", handle: "approve", args: { n: 3 } },
        { kind: "say", text: "Next one." },
        { kind: "read", path: "/tabs/1" },
      ],
    },
    {
      name: "elsewhere",
      group: "noise",
      title: "A tab the agent is not working in",
      about: "Tasks and build are open; the agent works in tasks while the build runs repeatedly on its own.",
      steps: [
        { kind: "start" },
        { kind: "say", text: "Write the notes as tasks." },
        ...opened("tasks", "build"),
        { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Draft the notes" } },
        { kind: "build", line: "running" },
        { kind: "build", line: "passed: 212 specs" },
        { kind: "act", path: "/tabs/2", handle: "rerun" },
        { kind: "build", line: "running" },
        { kind: "build", line: "failed: 1 spec fails" },
        { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Proofread the notes" } },
        { kind: "verb", verb: "done", path: "/tabs/1" },
        { kind: "act", path: "/tabs/2", handle: "rerun" },
        { kind: "build", line: "running" },
        { kind: "build", line: "passed: 214 specs" },
        { kind: "say", text: "And the proofreading?" },
        { kind: "call", path: "/tabs/1/tasks/2", handle: "done" },
        { kind: "verb", verb: "done", path: "/tabs/1" },
      ],
    },
    {
      name: "long",
      group: "noise",
      title: "What is detail",
      about: "Forty tasks, thirty of them done with a note each, then approved by the person, and read back at /.",
      steps: [
        { kind: "start" },
        { kind: "say", text: "Track the port as tasks." },
        ...opened("tasks"),
        {
          kind: "program",
          what: "add forty tasks, note thirty and mark them done",
          code:
            `for (const title of ${JSON.stringify(FORTY)}) await root.call("/tabs/1", "add", { title })\n` +
            `for (let n = 1; n <= 30; n++) {\n` +
            `  await root.call(\`/tabs/1/tasks/\${n}\`, "annotate", { n, text: \`Checked on staging, see PR #\${100 + n}\` })\n` +
            `  await root.call(\`/tabs/1/tasks/\${n}\`, "done", { n })\n` +
            `}\n` +
            `console.log("40 added, 30 in review")`,
        },
        { kind: "verb", verb: "done", path: "/tabs/1" },
        { kind: "acts", what: "approves tasks 1 to 30", calls: Array.from({ length: 30 }, (_, i) => ({ path: `/tabs/1/tasks/${i + 1}`, handle: "approve", args: { n: i + 1 } })) },
        { kind: "say", text: "Where are we with the port?" },
        { kind: "read", path: "/" },
      ],
    },
    {
      name: "moved",
      group: "noise",
      title: "A place that moves",
      about: "The agent works in tasks; the person closes the tab and opens tasks again, a new tab. The agent calls the old path.",
      steps: [
        { kind: "start" },
        { kind: "say", text: "Track the release as tasks." },
        ...opened("tasks"),
        { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Write the notes" } },
        { kind: "verb", verb: "done", path: "/tabs/1" },
        { kind: "act", path: "/", handle: "close", args: { n: 1 } },
        { kind: "act", path: "/", handle: "open", args: { surface: "tasks" } },
        { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Tag the release" } },
        { kind: "read", path: "/tabs/1/tasks/1" },
        { kind: "read", path: "/" },
        { kind: "call", path: "/tabs/2", handle: "add", args: { title: "Tag the release" } },
        { kind: "verb", verb: "done", path: "/tabs/2" },
      ],
    },
    {
      name: "reload",
      group: "noise",
      title: "A reload under the agent",
      about: "While the agent works, the tasks surface's code changes on disk: its description, its how and a fact at /.",
      steps: [
        { kind: "start" },
        { kind: "say", text: "Track the release as tasks." },
        ...opened("tasks"),
        { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Write the notes" } },
        {
          kind: "code",
          what: "the tasks surface gains a fact at /, and its description and how change",
          surface: "tasks",
          file: "src/surface.ts",
          edits: [
            ['description: "Track the project\'s tasks. Use when work is asked for."', 'description: "Track the project\'s tasks and when they are due. Use when work is asked for."'],
            ['title: "Tasks",', 'title: "Tasks",\n      due: "Friday",'],
            ['reopening sends it back to do."', 'reopening sends it back to do. due is when the work is due."'],
          ],
        },
        { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Tag the release" }, timing: "called while the root loads the changed code: what it is told depends on how far the reload is" },
        { kind: "reloaded" },
        { kind: "call", path: "/tabs/1", handle: "add", args: { title: "Publish the package" } },
        { kind: "verb", verb: "done", path: "/tabs/1" },
      ],
    },
  ]
}
