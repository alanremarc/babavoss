// Issues with their state and labels. The description renders as Markdown without fetching media.
import { CircleCheck, CircleDot, ExternalLink, X } from "lucide-react"
import Markdown from "react-markdown"
import gfm from "remark-gfm"
import {
  Button,
  Collection,
  Detail,
  DetailHeader,
  Picker,
  Split,
  Status,
  exactly,
  field,
  update,
  useDescription,
  when,
} from "@voss/baba"
import type { Frame } from "@voss/baba"
import type { tools } from "../../dist/client.ts"

type Issue = Awaited<ReturnType<typeof tools.github.issues>>[number]
const github = "https://github.com/alanremarc/babavoss/issues/"
const states = [
  { id: "open", label: "Open" },
  { id: "closed", label: "Closed" },
  { id: "all", label: "All" },
]
const replies = (n: number) => n + (n === 1 ? " comment" : " comments")

export function Issues({
  frame,
  data,
  busy,
  waiting,
}: {
  frame: Frame
  data?: Issue[]
  busy: boolean
  waiting: boolean
}) {
  const state = field(frame, "state") || "open",
    label = field(frame, "label"),
    id = field(frame, "issue"),
    q = field(frame, "q").toLowerCase()
  const inState = (issue: Issue, wanted: string) => wanted === "all" || issue.state === wanted
  const found = (data ?? []).filter(
    (i) =>
      (!label || i.labels.some((l) => l.name === label)) &&
      [i.title, i.number, i.user.login, ...i.labels.map((l) => l.name)].join(" ").toLowerCase().includes(q)
  )
  const list = found.filter((i) => inState(i, state))
  // A linked issue opens whatever the list is narrowed to.
  const issue = id ? data?.find((i) => String(i.number) === id) : list[0]
  useDescription(frame, {
    title:
      id && issue
        ? "#" + issue.number + " · " + issue.title
        : (states.find((s) => s.id === state)?.label ?? "") + " issues" + (label ? " · " + label : ""),
  })
  const nothing = busy && !data ? (waiting ? "Reading GitHub…" : "") : "No matching issues"
  return (
    <Split
      open={!!id}
      onBack={() => update({ issue: null, tab: "issues" })}
      list={
        <Collection
          id="list"
          title="Issues"
          empty={nothing}
          selected={issue && String(issue.number)}
          onSelect={(issue) => update({ issue })}
          action={
            <span id="filters" className="flex min-w-0 gap-1">
              {label && (
                <Button
                  size="sm"
                  variant="outline"
                  className="min-w-0"
                  aria-label="Clear label"
                  hint="Clear label"
                  onClick={() => update({ label: null, issue: null, tab: "issues" })}
                >
                  <span className="truncate">{label}</span>
                  <X />
                </Button>
              )}
              <Picker
                id="state"
                aria-label="State"
                className="h-6"
                value={state}
                onChange={(e) =>
                  update({ state: e.target.value === "open" ? null : e.target.value, issue: null, tab: "issues" })
                }
              >
                {states.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} {found.filter((i) => inState(i, s.id)).length}
                  </option>
                ))}
              </Picker>
            </span>
          }
          menu={(id) => [
            {
              label: "Open on GitHub",
              icon: ExternalLink,
              run: () => window.open(github + encodeURIComponent(id), "_blank", "noopener,noreferrer"),
            },
          ]}
          items={list.map((i) => ({
            id: String(i.number),
            title: i.title,
            meta: ["#" + i.number, when(i.created_at), i.comments && replies(i.comments), ...i.labels.map((l) => l.name)]
              .filter(Boolean)
              .join(" · "),
            icon: i.state === "open" ? CircleDot : CircleCheck,
          }))}
        />
      }
    >
      <Detail>
        {issue ? (
          <>
            <DetailHeader>
              <h2 id="title" className="text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
                {issue.title}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                <Status value={issue.state} />
                <span>#{issue.number}</span>
                <span>{issue.user.login}</span>
                <time title={exactly(issue.created_at)}>{when(issue.created_at)}</time>
                {issue.comments > 0 && <span>{replies(issue.comments)}</span>}
                <span id="labels" className="flex flex-1 flex-wrap gap-1">
                  {issue.labels.map((l) => (
                    <Button
                      key={l.name}
                      size="sm"
                      variant="outline"
                      hint={"Issues with " + l.name}
                      onClick={() => update({ label: l.name, issue: null })}
                    >
                      {l.name}
                    </Button>
                  ))}
                </span>
                <Button variant="ghost" asChild>
                  <a href={github + issue.number} target="_blank" rel="noopener noreferrer">
                    <ExternalLink />
                    GitHub
                  </a>
                </Button>
              </div>
            </DetailHeader>
            <div
              key={issue.number}
              className="pane flex-1 px-4 py-3 text-[14px] leading-relaxed [overflow-wrap:anywhere] select-text
              [&_:is(h1,h2,h3,h4)]:mt-5 [&_:is(h1,h2,h3,h4)]:mb-2 [&_:is(h1,h2,h3,h4)]:font-semibold [&_:is(h1,h2)]:text-lg
              [&_p]:my-2.5 [&_ul]:list-disc [&_ol]:list-decimal [&_:is(ol,ul)]:pl-5 [&_li]:my-1 [&_li::marker]:text-subtle-foreground
              [&_a]:text-selection [&_a]:hover:underline [&_blockquote]:text-muted-foreground
              [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:text-[.9em]
              [&_pre]:my-3 [&_pre]:overflow-auto [&_pre]:rounded-xl [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0
              [&_:is(td,th)]:border-b [&_:is(td,th)]:py-1.5 [&_:is(td,th)]:pr-4 [&_th]:text-left"
            >
              {issue.body ? (
                <Markdown
                  skipHtml
                  remarkPlugins={[gfm]}
                  components={{
                    a: ({ href, children }) => (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        {children}
                      </a>
                    ),
                    img: ({ alt }) => <span>{alt}</span>,
                  }}
                >
                  {issue.body}
                </Markdown>
              ) : (
                <p className="text-muted-foreground">No description</p>
              )}
            </div>
          </>
        ) : (
          <div className="grid justify-items-start gap-3 p-4 text-muted-foreground">
            {id && data ? "#" + id + " is outside the latest 100" : nothing}
            {data && (
              <Button variant="outline" onClick={() => update({ issue: null, label: null, q: null, state: null, tab: "issues" })}>
                Open issues
              </Button>
            )}
          </div>
        )}
      </Detail>
    </Split>
  )
}
