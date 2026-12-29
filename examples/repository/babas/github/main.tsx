// Repository issues, commit activity and the workflow runs linked to each revision.
import {
  CircleCheck,
  CircleDot,
  ExternalLink,
  GitCommitHorizontal,
  Layers,
  Tag,
  Users,
  Workflow,
  X,
} from "lucide-react"
import {
  Button,
  Collection,
  Detail,
  DetailHeader,
  Footer,
  Picker,
  Refresh,
  Status,
  Workspace,
  cn,
  field,
  mount,
  update,
  useDescription,
  useFrame,
  useResource,
  voss,
} from "@voss/baba"
import type { Frame } from "@voss/baba"

type Issue = {
  number: number
  title: string
  body: string | null
  user: { login: string }
  labels: { name: string }[]
  state: string
  comments: number
  created_at: string
  pull_request?: unknown
}
type Commit = {
  sha: string
  author?: { login: string } | null
  commit: { author: { name: string }; committer: { date: string }; message: string }
}
const base = "https://github.com/alanremarc/babavoss/"
const by = (c: Commit) => c.author?.login || c.commit.author.name
const subject = (c: Commit) => c.commit.message.split("\n")[0] ?? ""
const utc = (c: Commit) => c.commit.committer.date.slice(0, 10)
const plural = (n: number, s: string) => n + " " + s + (n === 1 ? "" : "s")
const states = [
  { id: "open", label: "Open issues", icon: CircleDot },
  { id: "closed", label: "Closed issues", icon: CircleCheck },
  { id: "all", label: "All issues", icon: Layers },
]
const clear = { issue: null, commit: null, author: null, day: null, q: null, label: null }
const openCommit = (commit: string) => update({ commit })
function Filters({ frame, keys }: { frame: Frame; keys: string[] }) {
  const active = keys.filter((k) => field(frame, k))
  return active.length ? (
    <div className="flex flex-wrap gap-1" id="filters">
      {active.map((k) => (
        <Button
          key={k}
          hint={"Clear " + k}
          size="sm"
          variant="outline"
          className="max-w-full"
          onClick={() => update({ [k]: null, commit: null, issue: null })}
        >
          <X />
          <span className="truncate">{field(frame, k)}</span>
        </Button>
      ))}
    </div>
  ) : null
}
function Activity({ commits, matching, frame }: { commits: Commit[]; matching: Commit[]; frame: Frame }) {
  const now = Math.floor(Date.now() / 86400000)
  const dates = Array.from({ length: 28 }, (_, i) => new Date((now - 27 + i) * 86400000).toISOString().slice(0, 10))
  const cutoff = commits.length === 100 ? utc(commits[99]!) : ""
  const days = dates.map((date) => matching.filter((c) => utc(c) === date).length)
  const peak = Math.max(1, ...days)
  const authors = new Map<string, number>()
  for (const c of commits) authors.set(by(c), (authors.get(by(c)) ?? 0) + 1)
  const recent = matching.filter((c) => dates.includes(utc(c)))
  return (
    <section className="shrink-0 border-b border-border-subtle px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Commit activity</h2>
        <Picker
          id="author"
          className="max-w-[52%]"
          aria-label="Contributor"
          value={field(frame, "author")}
          onChange={(e) => update({ author: e.target.value || null, commit: null })}
        >
          <option value="">All contributors</option>
          {[...authors]
            .sort((a, b) => b[1] - a[1])
            .map(([name, n]) => (
              <option key={name} value={name}>
                {name} · {n}
              </option>
            ))}
        </Picker>
      </div>
      <div className="my-2 flex justify-between gap-1 text-xs tabular-nums text-muted-foreground">
        <span>
          {plural(recent.length, "commit")} · {plural(new Set(recent.map(by)).size, "contributor")}
        </span>
        <span>28 UTC days</span>
      </div>
      <div
        id="chart"
        role="group"
        aria-label="Commits by day"
        className="flex h-[clamp(38px,9vh,80px)] items-end gap-0.5"
      >
        {dates.map((date, i) => {
          const n = days[i]!,
            unknown = cutoff > date && !n,
            active = field(frame, "day") === date
          const label = date + " · " + (unknown ? "Outside sample" : plural(n, "commit"))
          return (
            <button
              key={date}
              className="flex h-full min-w-0 flex-1 items-end rounded-sm hover:bg-muted"
              title={label}
              aria-label={label}
              disabled={!!unknown}
              aria-pressed={active}
              onClick={() => update({ day: active ? null : date, commit: null })}
            >
              <span
                className={cn(
                  "bar-value w-full min-h-0.5 rounded-t-sm",
                  unknown
                    ? "border-t border-dashed"
                    : n
                      ? active
                        ? "bg-selection"
                        : "bg-selection/75 hover:bg-selection"
                      : "bg-input"
                )}
                style={{ height: (n / peak) * 100 + "%" }}
              />
            </button>
          )
        })}
      </div>
      <div className="mt-1 flex justify-between text-xs text-subtle-foreground">
        {dates.map((date, i) =>
          i % 7 === 0 || i === 27 ? (
            <span key={date}>
              {i === 27
                ? "Today"
                : new Date(date).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })}
            </span>
          ) : null
        )}
      </div>
    </section>
  )
}

function Repository() {
  const frame = useFrame()
  const tab = field(frame, "tab") === "commits",
    mode = field(frame, "state") || "open"
  const q = field(frame, "q"),
    search = q.toLowerCase(),
    label = field(frame, "label"),
    day = field(frame, "day"),
    author = field(frame, "author")
  const issueID = field(frame, "issue"),
    sha = field(frame, "commit")
  const { data, busy, waiting, error, refresh } = useResource(async () => {
    const [repo, commits, sample] = await Promise.all([
      voss.host.read<{ stargazers_count: number; forks_count: number }>("repo"),
      voss.host.read<Commit[]>("commits"),
      voss.host.read<Issue[]>("issues"),
    ])
    return { repo, commits, issues: sample.filter((i) => !i.pull_request), size: sample.length }
  })
  const issues = data?.issues ?? [],
    commits = data?.commits ?? []
  const filtered = issues.filter(
    (i) =>
      (mode === "all" || i.state === mode) &&
      (!label || i.labels.some((l) => l.name === label)) &&
      [i.title, i.number, ...i.labels.map((l) => l.name)].join(" ").toLowerCase().includes(search)
  )
  const issue = tab ? undefined : issueID ? filtered.find((i) => String(i.number) === issueID) : filtered[0]
  const matching = commits.filter(
    (c) => (!author || author === by(c)) && [c.sha, by(c), c.commit.message].join(" ").toLowerCase().includes(search)
  )
  const results = matching.filter((c) => !day || utc(c) === day)
  const commit = !tab ? undefined : sha ? results.find((c) => c.sha === sha) : results[0]
  const selection = commit?.sha ?? issue?.number
  const url = commit ? base + "commit/" + commit.sha : issue ? base + "issues/" + issue.number : ""
  const missing =
    busy && !data
      ? waiting
        ? "Reading GitHub…"
        : ""
      : tab
        ? sha
          ? "Commit " + sha.slice(0, 7) + " outside sample or filter"
          : "No matching commits"
        : issueID
          ? "Issue #" + issueID + " unavailable"
          : "No matching issues"
  const viewTitle = tab
    ? sha
      ? "Commit " + sha.slice(0, 7)
      : ["Commits", author, day, q].filter(Boolean).join(" · ")
    : issueID
      ? "Issue #" + issueID
      : label
        ? "Label · " + label
        : q
          ? "Issues · " + q
          : "Issues"
  useDescription(frame, { title: viewTitle })
  const others = commit ? results.filter((c) => c !== commit && by(c) === by(commit)).slice(0, 4) : []
  const rows = tab
    ? results.map((c) => ({
        id: c.sha,
        title: subject(c),
        meta: c.sha.slice(0, 7) + " · " + by(c) + " · " + utc(c),
        icon: GitCommitHorizontal,
      }))
    : filtered.map((i) => ({
        id: String(i.number),
        title: i.title,
        meta: "#" + i.number + " · " + i.user.login + " · " + plural(i.comments, "comment"),
        icon: i.state === "open" ? CircleDot : CircleCheck,
      }))
  return (
    <Workspace
      placeholder={tab ? "Search commits, hashes and authors" : "Search issues, numbers and labels"}
      searchID="q"
      search={q}
      onSearch={(q) => update({ q: q || null, issue: null, commit: null }, true)}
      group={tab ? "commits" : mode}
      pickerID="state"
      onGroup={(id) =>
        update({
          ...clear,
          tab: id === "commits" ? "commits" : null,
          state: id === "all" || id === "closed" ? id : null,
        })
      }
      groups={[
        {
          title: "Issues",
          items: states.map((s) => ({ ...s, count: issues.filter((i) => s.id === "all" || i.state === s.id).length })),
        },
        {
          title: "Activity",
          items: [{ id: "commits", label: "Commits", icon: GitCommitHorizontal, count: commits.length }],
        },
      ]}
      actions={
        <>
          <small className="hidden text-xs tabular-nums text-muted-foreground lg:block">
            {data && data.repo.stargazers_count + " stars · " + data.repo.forks_count + " forks"}
          </small>
          <Button id="deploy" variant="ghost" onClick={() => voss.open("./deployment")}>
            <Workflow />
            Deployment
          </Button>
          <Refresh busy={busy} onClick={refresh} />
        </>
      }
      error={error}
      list={
        <Collection
          title={tab ? "Commits" : "Issues"}
          id="list"
          selected={String(selection ?? "")}
          items={rows}
          menu={(id) => [
            {
              label: tab ? "Open commit" : "Open issue",
              icon: tab ? GitCommitHorizontal : CircleDot,
              run: () => (tab ? openCommit(id) : update({ issue: id })),
            },
            ...(tab
              ? [
                  {
                    label: "Workflow runs",
                    icon: Workflow,
                    run: () => void voss.open("./deployment?commit=" + encodeURIComponent(id)),
                  },
                ]
              : []),
            {
              label: "Open on GitHub",
              icon: ExternalLink,
              run: () =>
                window.open(
                  base + (tab ? "commit/" : "issues/") + encodeURIComponent(id),
                  "_blank",
                  "noopener,noreferrer"
                ),
            },
          ]}
          onSelect={(id) => (tab ? openCommit(id) : update({ issue: id }))}
          empty={missing}
        />
      }
    >
      <Detail>
        {tab && <Activity commits={commits} matching={matching} frame={frame} />}
        <DetailHeader>
          <Filters frame={frame} keys={tab ? ["author", "day"] : ["label"]} />
          {issue && (
            <div className="flex items-center gap-2">
              {issue.state === "open" ? <CircleDot size={15} /> : <CircleCheck size={15} />}
              <strong className="flex-1">Issue #{issue.number}</strong>
              <Status value={issue.state} />
            </div>
          )}
          {commit && (
            <div className="flex items-center gap-2">
              <GitCommitHorizontal size={15} />
              <strong className="flex-1 truncate">Commit {commit.sha.slice(0, 7)}</strong>
              <Button
                id="runs"
                variant="outline"
                onClick={() => voss.open("./deployment?commit=" + encodeURIComponent(commit.sha))}
              >
                <Workflow />
                Workflow runs
              </Button>
            </div>
          )}
          <h1 id="title" className="text-lg font-semibold leading-snug tracking-tight [overflow-wrap:anywhere]">
            {commit ? subject(commit) : (issue?.title ?? missing)}
          </h1>
          {issue && (
            <div className="text-xs text-muted-foreground">
              {issue.user.login} · {new Date(issue.created_at).toLocaleDateString()} ·{" "}
              {plural(issue.comments, "comment")}
            </div>
          )}
          <div id="labels" className="flex flex-wrap items-center gap-1 empty:hidden">
            {issue?.labels.map((l) => (
              <Button size="sm" key={l.name} variant="outline" onClick={() => update({ label: l.name, issue: null })}>
                <Tag />
                {l.name}
              </Button>
            ))}
            {commit && (
              <>
                <Button variant="ghost" size="sm" onClick={() => update({ author: by(commit), commit: null })}>
                  <Users />
                  {by(commit)}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {new Date(commit.commit.committer.date).toLocaleString()}
                </span>
              </>
            )}
          </div>
        </DetailHeader>
        <div
          key={selection}
          className="pane flex-1 p-4 text-base leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] max-[681px]:max-h-[55dvh]"
        >
          {issue &&
            (issue.body || "No description.").split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, i) =>
              part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
                <strong key={i}>{part.slice(2, -2)}</strong>
              ) : part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
                <code className="rounded bg-muted px-1 text-sm" key={i}>
                  {part.slice(1, -1)}
                </code>
              ) : (
                part
              )
            )}
          {commit?.commit.message.split("\n").slice(1).join("\n").trim()}
          {commit && others.length > 0 && (
            <section className="mt-3 border-t border-border-subtle pt-3">
              <h2 className="mb-1 text-sm font-medium">More from {by(commit)}</h2>
              {others.map((c) => (
                <Button
                  key={c.sha}
                  variant="ghost"
                  className="w-full justify-start gap-2 px-1 font-normal"
                  onClick={() => openCommit(c.sha)}
                >
                  <code className="text-xs text-muted-foreground">{c.sha.slice(0, 7)}</code>
                  <span className="flex-1 truncate text-left">{subject(c)}</span>
                  <time className="text-xs text-muted-foreground">{utc(c)}</time>
                </Button>
              ))}
            </section>
          )}
        </div>
        <Footer>
          <span className="flex-1 truncate">
            alanremarc / babavoss ·{" "}
            {tab ? commits.length + " latest commits" : issues.length + " issues in " + (data?.size ?? 0) + " results"}
          </span>
          {url && (
            <Button size="sm" variant="ghost" asChild>
              <a href={url} target="_blank" rel="noopener noreferrer">
                <ExternalLink />
                GitHub
              </a>
            </Button>
          )}
        </Footer>
      </Detail>
    </Workspace>
  )
}
mount(<Repository />)
